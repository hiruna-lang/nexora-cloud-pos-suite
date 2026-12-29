import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrisma, TenantPrismaClient } from '@nexora/db-tenant';
import { PERMISSIONS } from '@nexora/permissions';
import type {
  CloseShiftInput,
  OpenShiftInput,
  ShiftCashMovementInput,
} from '@nexora/validation';
import { CryptoService } from '../../common/crypto/crypto.service';
import { verifyApprover } from '../../common/crypto/verify-approver';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';

@Injectable()
export class ShiftsService {
  constructor(private readonly crypto: CryptoService) {}

  async listShifts(db: TenantPrismaClient, branchIds: string[], branchId?: string) {
    if (branchId) assertUserBranchAccess(branchIds, branchId);
    const items = await db.registerShift.findMany({
      where: { branchId: branchId ? branchId : { in: branchIds } },
      include: {
        terminal: { select: { code: true, name: true } },
        openedBy: { select: { fullName: true } },
        closedBy: { select: { fullName: true } },
      },
      orderBy: { openedAt: 'desc' },
      take: 50,
    });
    return serializeSafeJson(items);
  }

  async openShift(params: {
    db: TenantPrismaClient;
    input: OpenShiftInput;
    actorUserId: string;
  }) {
    const active = await params.db.registerShift.findFirst({
      where: { terminalId: params.input.terminalId, status: 'OPEN' },
    });
    if (active) {
      throw new ConflictException({
        code: 'SHIFT_ALREADY_OPEN',
        message: 'A register shift is already open on this terminal',
      });
    }

    const shift = await params.db.$transaction(async (tx) => {
      const created = await tx.registerShift.create({
        data: {
          branchId: params.input.branchId,
          terminalId: params.input.terminalId,
          openedById: params.actorUserId,
          openingFloatMinor: BigInt(params.input.openingFloatMinor),
          expectedCashMinor: BigInt(params.input.openingFloatMinor),
          notes: params.input.notes,
          entries: {
            create: {
              type: 'OPENING_FLOAT',
              amountMinor: BigInt(params.input.openingFloatMinor),
              reason: 'Opening cash float',
              createdById: params.actorUserId,
            },
          },
        },
        include: { entries: true },
      });

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'SHIFT.OPENED',
          entityType: 'RegisterShift',
          entityId: created.id,
          metadata: { openingFloatMinor: params.input.openingFloatMinor },
        },
      });
      return created;
    });

    return serializeSafeJson(shift);
  }

  async recordCashMovement(params: {
    db: TenantPrismaClient;
    shiftId: string;
    input: ShiftCashMovementInput;
    actorUserId: string;
  }) {
    const shift = await params.db.registerShift.findUnique({ where: { id: params.shiftId } });
    if (!shift) {
      throw new NotFoundException({ code: 'SHIFT_NOT_FOUND', message: 'Register shift not found' });
    }
    if (shift.status !== 'OPEN') {
      throw new BadRequestException({
        code: 'SHIFT_IMMUTABLE',
        message: 'Closed register shifts cannot be modified',
      });
    }

    const signedDelta =
      params.input.type === 'CASH_IN'
        ? BigInt(params.input.amountMinor)
        : -BigInt(params.input.amountMinor);

    const updated = await params.db.$transaction(async (tx) => {
      await this.lockOpenShift(tx, shift.id);
      await tx.registerShiftEntry.create({
        data: {
          registerShiftId: shift.id,
          type: params.input.type,
          amountMinor: BigInt(params.input.amountMinor),
          reason: params.input.reason,
          createdById: params.actorUserId,
        },
      });
      return tx.registerShift.update({
        where: { id: shift.id },
        data: { expectedCashMinor: { increment: signedDelta } },
        include: { entries: { orderBy: { createdAt: 'desc' } } },
      });
    });
    return serializeSafeJson(updated);
  }

  /** Every action on a single shift must stay inside the user's branches. */
  async assertShiftAccess(db: TenantPrismaClient, branchIds: string[], shiftId: string) {
    const shift = await db.registerShift.findUnique({
      where: { id: shiftId },
      select: { branchId: true },
    });
    if (!shift) {
      throw new NotFoundException({ code: 'SHIFT_NOT_FOUND', message: 'Register shift not found' });
    }
    assertUserBranchAccess(branchIds, shift.branchId);
  }

  private async lockOpenShift(tx: TenantPrisma.TransactionClient, shiftId: string) {
    await tx.$queryRaw`SELECT id FROM register_shifts WHERE id = ${shiftId} FOR UPDATE`;
    const shift = await tx.registerShift.findUniqueOrThrow({ where: { id: shiftId } });
    if (shift.status !== 'OPEN') {
      throw new ConflictException({
        code: 'SHIFT_ALREADY_CLOSED',
        message: 'Register shift is already closed and immutable',
      });
    }
    return shift;
  }

  async getReportSnapshot(db: TenantPrismaClient, shiftId: string) {
    const shift = await db.registerShift.findUnique({
      where: { id: shiftId },
      include: {
        terminal: true,
        openedBy: { select: { fullName: true } },
        closedBy: { select: { fullName: true } },
        entries: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!shift) {
      throw new NotFoundException({ code: 'SHIFT_NOT_FOUND', message: 'Register shift not found' });
    }

    const salesAgg = await db.sale.aggregate({
      where: { registerShiftId: shift.id, status: { in: ['COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED'] } },
      _count: { id: true },
      _sum: { grandTotalMinor: true, taxTotalMinor: true, totalDiscountMinor: true },
    });

    const paymentsByMethod = await db.payment.groupBy({
      by: ['method'],
      where: { sale: { registerShiftId: shift.id } },
      _sum: { amountMinor: true },
      _count: { id: true },
    });

    return serializeSafeJson({
      reportType: shift.status === 'CLOSED' ? 'Z_REPORT_IMMUTABLE' : 'X_REPORT_LIVE',
      shift,
      salesCount: salesAgg._count.id,
      grossSalesMinor: salesAgg._sum.grandTotalMinor ?? 0n,
      taxTotalMinor: salesAgg._sum.taxTotalMinor ?? 0n,
      discountTotalMinor: salesAgg._sum.totalDiscountMinor ?? 0n,
      paymentsByMethod: paymentsByMethod.map((p) => ({
        method: p.method,
        count: p._count.id,
        totalMinor: p._sum.amountMinor ?? 0n,
      })),
    });
  }

  /**
   * Closes shift permanently and records expected vs actual cash variance.
   * A difference above the business tolerance needs a reason and someone with approval authority.
   * Posted Z-reports are immutable.
   */
  async closeShift(params: {
    db: TenantPrismaClient;
    shiftId: string;
    input: CloseShiftInput;
    actorUserId: string;
    canApproveVariance?: boolean;
  }) {
    const shift = await params.db.registerShift.findUnique({ where: { id: params.shiftId } });
    if (!shift) {
      throw new NotFoundException({ code: 'SHIFT_NOT_FOUND', message: 'Register shift not found' });
    }
    if (shift.status === 'CLOSED') {
      throw new ConflictException({
        code: 'SHIFT_ALREADY_CLOSED',
        message: 'Register shift is already closed and immutable',
      });
    }

    const actualMinor = BigInt(params.input.actualCashMinor);
    const settings = await params.db.tenantSettings.findFirst();
    const toleranceMinor = BigInt(settings?.cashVarianceToleranceMinor ?? 0);
    const approverId = params.input.managerApproval
      ? (
          await verifyApprover({
            db: params.db,
            crypto: this.crypto,
            branchId: shift.branchId,
            ...params.input.managerApproval,
            anyOfPermissions: [PERMISSIONS.SHIFT_APPROVE_VARIANCE],
          })
        ).id
      : params.canApproveVariance
        ? params.actorUserId
        : null;

    const closed = await params.db.$transaction(async (tx) => {
      // Read expected cash under the lock so a late sale or movement is always counted
      const { expectedCashMinor } = await this.lockOpenShift(tx, shift.id);
      const varianceMinor = actualMinor - expectedCashMinor;
      const needsApproval =
        varianceMinor > toleranceMinor || varianceMinor < -toleranceMinor;
      if (needsApproval && !approverId) {
        // The error does not repeat the difference; a recount or a manager settles it
        throw new ForbiddenException({
          code: 'VARIANCE_APPROVAL_REQUIRED',
          message: 'Counted cash does not match. Recount, or ask a manager to approve.',
        });
      }
      if (needsApproval && !params.input.notes) {
        throw new BadRequestException({
          code: 'VARIANCE_REASON_REQUIRED',
          message: 'Enter a reason for the cash difference',
        });
      }
      const updated = await tx.registerShift.update({
        where: { id: shift.id },
        data: {
          status: 'CLOSED',
          closedById: params.actorUserId,
          actualCashMinor: actualMinor,
          varianceMinor,
          varianceApprovedBy: needsApproval ? approverId : null,
          notes: params.input.notes ?? shift.notes,
          closedAt: new Date(),
        },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'SHIFT.CLOSED_Z_REPORT',
          entityType: 'RegisterShift',
          entityId: shift.id,
          metadata: {
            expectedCashMinor: Number(expectedCashMinor),
            actualCashMinor: Number(actualMinor),
            varianceMinor: Number(varianceMinor),
            varianceApprovedBy: needsApproval ? approverId : null,
          },
        },
      });
      return updated;
    });

    return serializeSafeJson(closed);
  }
}
