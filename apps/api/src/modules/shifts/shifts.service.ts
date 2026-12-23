import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import type {
  CloseShiftInput,
  OpenShiftInput,
  ShiftCashMovementInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';

@Injectable()
export class ShiftsService {
  async listShifts(db: TenantPrismaClient, branchId?: string) {
    const items = await db.registerShift.findMany({
      where: branchId ? { branchId } : undefined,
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
   * Posted Z-reports are immutable.
   */
  async closeShift(params: {
    db: TenantPrismaClient;
    shiftId: string;
    input: CloseShiftInput;
    actorUserId: string;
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
    const varianceMinor = actualMinor - shift.expectedCashMinor;

    const closed = await params.db.$transaction(async (tx) => {
      const updated = await tx.registerShift.update({
        where: { id: shift.id },
        data: {
          status: 'CLOSED',
          closedById: params.actorUserId,
          actualCashMinor: actualMinor,
          varianceMinor,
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
            expectedCashMinor: Number(shift.expectedCashMinor),
            actualCashMinor: Number(actualMinor),
            varianceMinor: Number(varianceMinor),
          },
        },
      });
      return updated;
    });

    return serializeSafeJson(closed);
  }
}
