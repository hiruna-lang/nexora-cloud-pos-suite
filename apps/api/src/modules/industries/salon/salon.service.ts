import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { multiplyMinorByQuantity } from '@nexora/money';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import type {
  CompleteSalonAppointmentInput,
  CreateRecurringSalonAppointmentInput,
  CreateSalonAppointmentInput,
  CreateSalonPackageInput,
  CreateSalonResourceInput,
  UpsertSalonServiceInput,
} from '@nexora/validation';
import { nextDocumentNumber } from '../../../common/documents/document-number';
import { serializeSafeJson } from '../../../common/filters/global-exception.filter';
import { applyScheduledPrices } from '../../../common/pricing/scheduled-price';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { InventoryService } from '../../inventory/inventory.service';

/**
 * Product 10 — Salon & Spa POS Service.
 * Protects chair/room resources and staff schedules from simultaneous double-booking
 * via PostgreSQL transaction advisory locks + overlap checks.
 * Strictly avoids deducting retail stock for service-only sales unless an explicit
 * consumable usage rule (`consumableVariantId` + `consumableQty`) is configured.
 */
@Injectable()
export class SalonService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
  ) {}

  async upsertSalonService(params: {
    db: TenantPrismaClient;
    input: UpsertSalonServiceInput;
    actorUserId: string;
  }) {
    const variant = await params.db.productVariant.findUnique({
      where: { id: params.input.variantId },
      include: { product: true },
    });
    if (!variant) {
      throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Service item not found' });
    }
    if (variant.product.itemType !== 'SERVICE') {
      await params.db.product.update({
        where: { id: variant.productId },
        data: { itemType: 'SERVICE' },
      });
    }
    return params.db.salonServiceItem.upsert({
      where: { variantId: params.input.variantId },
      create: {
        variantId: params.input.variantId,
        durationMinutes: params.input.durationMinutes,
        defaultCommissionBps: params.input.defaultCommissionBps,
        consumableVariantId: params.input.consumableVariantId,
        consumableQty: params.input.consumableQtyDecimal,
        staffPricingJson: params.input.staffPricingMinor,
      },
      update: {
        durationMinutes: params.input.durationMinutes,
        defaultCommissionBps: params.input.defaultCommissionBps,
        consumableVariantId: params.input.consumableVariantId,
        consumableQty: params.input.consumableQtyDecimal,
        staffPricingJson: params.input.staffPricingMinor,
      },
    });
  }

  async createResource(db: TenantPrismaClient, input: CreateSalonResourceInput) {
    return db.salonResource.create({
      data: {
        branchId: input.branchId,
        code: input.code,
        name: input.name,
        resourceType: input.resourceType,
      },
    });
  }

  async listResources(db: TenantPrismaClient, branchId?: string) {
    return db.salonResource.findMany({
      where: { branchId: branchId || undefined, isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Concurrency-hardened appointment booking using PostgreSQL transactional advisory lock
   * (`pg_advisory_xact_lock`) keyed to the branch so two simultaneous requests cannot
   * double-book the same chair/room resource or the same staff member.
   */
  async bookAppointment(params: {
    db: TenantPrismaClient;
    input: CreateSalonAppointmentInput;
    actorUserId: string;
  }) {
    const startsAt = new Date(params.input.startsAt);
    const endsAt = new Date(params.input.endsAt);
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestException({
        code: 'INVALID_APPOINTMENT_RANGE',
        message: 'Appointment end time must be after start time.',
      });
    }

    return params.db.$transaction(async (tx) => {
      // Serialize concurrent appointment conflict checks within this branch
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`salon_appt_${params.input.branchId}`}))`;

      const overlapping = await tx.salonAppointment.findMany({
        where: {
          branchId: params.input.branchId,
          status: { in: ['BOOKED', 'CHECKED_IN', 'IN_SERVICE'] },
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
      });

      for (const existing of overlapping) {
        if (params.input.resourceId && existing.resourceId === params.input.resourceId) {
          throw new ConflictException({
            code: 'RESOURCE_DOUBLE_BOOKED',
            message: `Selected chair/room is already booked during this slot (${existing.appointmentNumber}).`,
          });
        }
        const sharedStaff = existing.staffUserIds.find((id) =>
          params.input.staffUserIds.includes(id),
        );
        if (sharedStaff) {
          throw new ConflictException({
            code: 'STAFF_DOUBLE_BOOKED',
            message: `Assigned staff member is already booked during this slot (${existing.appointmentNumber}).`,
          });
        }
      }

      const appt = await tx.salonAppointment.create({
        data: {
          appointmentNumber: `APT-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 90 + 10)}`,
          branchId: params.input.branchId,
          customerId: params.input.customerId,
          resourceId: params.input.resourceId,
          staffUserIds: params.input.staffUserIds,
          serviceVariantIds: params.input.serviceVariantIds,
          startsAt,
          endsAt,
          isWalkIn: params.input.isWalkIn,
          status: 'BOOKED',
          depositMinor: BigInt(params.input.depositMinor),
          cancellationPolicyNotes: params.input.cancellationPolicyNotes,
          notes: params.input.notes,
          createdById: params.actorUserId,
        },
      });

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'SALON.APPOINTMENT_BOOKED',
          entityType: 'SalonAppointment',
          entityId: appt.id,
          metadata: {
            appointmentNumber: appt.appointmentNumber,
            resourceId: appt.resourceId,
            staffCount: appt.staffUserIds.length,
          },
        },
      });
      return appt;
    });
  }

  async listAppointments(db: TenantPrismaClient, branchId?: string, status?: string) {
    const appts = await db.salonAppointment.findMany({
      where: {
        branchId: branchId || undefined,
        status: (status as never) || undefined,
      },
      orderBy: { startsAt: 'asc' },
      take: 100,
    });
    const custIds = Array.from(new Set(appts.map((a) => a.customerId)));
    const customers = custIds.length
      ? await db.customer.findMany({ where: { id: { in: custIds } } })
      : [];
    const custMap = new Map(customers.map((c) => [c.id, c]));
    return appts.map((a) => ({
      ...a,
      customerName: custMap.get(a.customerId)?.name ?? a.customerId,
      customerPhone: custMap.get(a.customerId)?.phone ?? '',
    }));
  }

  async updateAppointmentStatus(params: {
    db: TenantPrismaClient;
    appointmentId: string;
    status: 'CHECKED_IN' | 'IN_SERVICE' | 'CANCELLED' | 'NO_SHOW' | 'WAITLISTED';
    actorUserId: string;
  }) {
    const existing = await params.db.salonAppointment.findUnique({
      where: { id: params.appointmentId },
    });
    if (!existing) {
      throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found' });
    }
    const updated = await params.db.salonAppointment.update({
      where: { id: existing.id },
      data: { status: params.status },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'SALON.APPOINTMENT_STATUS_UPDATED',
        entityType: 'SalonAppointment',
        entityId: updated.id,
        metadata: { status: params.status },
      },
    });
    return updated;
  }

  /**
   * Completes appointment, computes staff-specific service prices, retail product add-ons,
   * optional consumable rules ONLY when configured (never deducting stock for pure services),
   * staff commissions (auto-reversible via ReturnsService), and tips.
   */
  async completeAppointmentAndBill(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    appointmentId: string;
    input: CompleteSalonAppointmentInput;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: `SALON_BILL_${params.appointmentId}`,
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const result = await params.db.$transaction(async (tx) => {
          const appt = await tx.salonAppointment.findUnique({
            where: { id: params.appointmentId },
          });
          if (!appt) {
            throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found' });
          }
          if (appt.status === 'COMPLETED' || appt.status === 'CANCELLED') {
            throw new ConflictException({
              code: 'APPOINTMENT_CLOSED',
              message: `Appointment is already ${appt.status}.`,
            });
          }

          const shift = await tx.registerShift.findUnique({
            where: { id: params.input.registerShiftId },
          });
          if (!shift || shift.status !== 'OPEN') {
            throw new ConflictException({
              code: 'SHIFT_NOT_OPEN',
              message: 'An open register shift is required for salon checkout.',
            });
          }

          const primaryStaffId = appt.staffUserIds[0]!;
          const allVariantIds = Array.from(
            new Set([
              ...appt.serviceVariantIds,
              ...params.input.retailLines.map((r) => r.variantId),
            ]),
          );
          const [baseVariants, serviceConfigs, settings] = await Promise.all([
            tx.productVariant.findMany({
              where: { id: { in: allVariantIds } },
              include: { product: true },
            }),
            tx.salonServiceItem.findMany({
              where: { variantId: { in: appt.serviceVariantIds } },
            }),
            tx.tenantSettings.findFirst(),
          ]);
          const variants = await applyScheduledPrices(
            tx,
            { warehouseId: params.input.warehouseId },
            baseVariants,
          );

          const varMap = new Map(variants.map((v) => [v.id, v]));
          const svcMap = new Map(serviceConfigs.map((s) => [s.variantId, s]));

          let subtotalMinor = 0n;
          let totalCogsMinor = 0n;
          let totalCommissionMinor = 0n;

          const saleLines: Array<{
            variantId: string;
            itemNameSnapshot: string;
            skuSnapshot: string;
            quantity: string;
            unitPriceMinor: bigint;
            unitCostMinor: bigint;
            lineDiscountMinor: bigint;
            taxRateBpsSnapshot: number;
            taxMinor: bigint;
            lineTotalMinor: bigint;
          }> = [];

          // 1. Service lines — NEVER deduct ordinary stock unless consumable rule configured
          for (const svcVarId of appt.serviceVariantIds) {
            const v = varMap.get(svcVarId);
            if (!v) continue;
            const cfg = svcMap.get(svcVarId);
            const staffPrices = (cfg?.staffPricingJson ?? {}) as Record<string, number>;
            const unitPriceMinor = BigInt(
              staffPrices[primaryStaffId] ?? Number(v.sellingPriceMinor),
            );
            subtotalMinor += unitPriceMinor;

            let consumableCostMinor = 0n;
            if (cfg?.consumableVariantId && cfg.consumableQty) {
              const qtyStr = cfg.consumableQty.toString();
              const res = await this.inventoryService.applyStockDeltaTx({
                tx,
                warehouseId: params.input.warehouseId,
                variantId: cfg.consumableVariantId,
                quantityDeltaDecimal: `-${qtyStr}`,
                movementType: 'SALE',
                allowNegativeStock: false,
                referenceType: 'SalonConsumable',
                referenceId: appt.appointmentNumber,
                notes: `Salon service consumable for ${v.name}`,
                actorUserId: params.user.id,
              });
              consumableCostMinor = multiplyMinorByQuantity(res.weightedAvgCostMinor, qtyStr);
              totalCogsMinor += consumableCostMinor;
            }

            const commBps = cfg?.defaultCommissionBps ?? 1000;
            totalCommissionMinor += (unitPriceMinor * BigInt(commBps) + 5000n) / 10000n;

            saleLines.push({
              variantId: v.id,
              itemNameSnapshot: v.name,
              skuSnapshot: v.sku,
              quantity: '1',
              unitPriceMinor,
              unitCostMinor: consumableCostMinor,
              lineDiscountMinor: 0n,
              taxRateBpsSnapshot: 0,
              taxMinor: 0n,
              lineTotalMinor: unitPriceMinor,
            });
          }

          // 2. Explicit Retail Product add-ons — deduct normal retail inventory
          for (const rl of params.input.retailLines) {
            const v = varMap.get(rl.variantId);
            if (!v) {
              throw new NotFoundException({ code: 'RETAIL_VARIANT_NOT_FOUND', message: 'Retail variant not found' });
            }
            const res = await this.inventoryService.applyStockDeltaTx({
              tx,
              warehouseId: params.input.warehouseId,
              variantId: v.id,
              quantityDeltaDecimal: `-${rl.quantityDecimal}`,
              movementType: 'SALE',
              allowNegativeStock: false,
              referenceType: 'SalonRetailSale',
              referenceId: appt.appointmentNumber,
              actorUserId: params.user.id,
            });
            const lineTotal = multiplyMinorByQuantity(Number(v.sellingPriceMinor), rl.quantityDecimal);
            const lineCogs = multiplyMinorByQuantity(res.weightedAvgCostMinor, rl.quantityDecimal);
            subtotalMinor += lineTotal;
            totalCogsMinor += lineCogs;

            saleLines.push({
              variantId: v.id,
              itemNameSnapshot: v.name,
              skuSnapshot: v.sku,
              quantity: rl.quantityDecimal,
              unitPriceMinor: v.sellingPriceMinor,
              unitCostMinor: BigInt(res.weightedAvgCostMinor),
              lineDiscountMinor: 0n,
              taxRateBpsSnapshot: 0,
              taxMinor: 0n,
              lineTotalMinor: lineTotal,
            });
          }

          const grandTotalMinor = subtotalMinor + BigInt(params.input.tipMinor);
          const totalPaidMinor = params.input.payments.reduce(
            (acc, p) => acc + BigInt(p.amountMinor),
            appt.depositMinor,
          );
          if (totalPaidMinor < grandTotalMinor) {
            throw new BadRequestException({
              code: 'INSUFFICIENT_PAYMENT',
              message: `Total paid including deposit (${totalPaidMinor.toString()}) is less than total (${grandTotalMinor.toString()}).`,
            });
          }

          const seq = Date.now().toString(36).toUpperCase();
          const saleNumber = `SLN-${seq}`;
          const invoiceNumber = await nextDocumentNumber(
            tx,
            'INVOICE',
            `${settings?.invoicePrefix ?? 'INV'}-SLN-${seq}`,
          );

          const sale = await tx.sale.create({
            data: {
              saleNumber,
              idempotencyKey: params.input.idempotencyKey,
              branchId: appt.branchId,
              terminalId: params.input.terminalId,
              registerShiftId: params.input.registerShiftId,
              cashierId: params.user.id,
              customerId: appt.customerId,
              status: 'COMPLETED',
              currencyCode: params.tenant.currencyCode,
              grossSubtotalMinor: subtotalMinor,
              totalDiscountMinor: 0n,
              netSubtotalMinor: subtotalMinor,
              serviceChargeMinor: BigInt(params.input.tipMinor),
              taxTotalMinor: 0n,
              roundingAdjustmentMinor: 0n,
              grandTotalMinor,
              paidTotalMinor: totalPaidMinor,
              changeMinor: totalPaidMinor - grandTotalMinor,
              totalCogsMinor,
              notes: `Salon Appointment ${appt.appointmentNumber} (Tip: ${params.input.tipMinor})`,
              completedAt: new Date(),
              lines: { create: saleLines },
              invoice: { create: { invoiceNumber, isDemo: params.tenant.isDemo } },
              payments: {
                create: params.input.payments.map((p) => ({
                  method: p.method,
                  verificationMode: p.method === 'CASH' ? 'CASH_DRAWER' : 'MANUAL_EXTERNAL',
                  amountMinor: BigInt(p.amountMinor),
                  referenceNo: p.referenceNo,
                  recordedById: params.user.id,
                })),
              },
            },
            include: { lines: true, invoice: true, payments: true },
          });

          if (totalCommissionMinor > 0n) {
            await tx.salesCommission.create({
              data: {
                saleId: sale.id,
                staffUserId: primaryStaffId,
                rateBps: 1000,
                commissionMinor: totalCommissionMinor,
                status: 'EARNED',
              },
            });
          }

          const completedAppt = await tx.salonAppointment.update({
            where: { id: appt.id },
            data: { status: 'COMPLETED', tipMinor: BigInt(params.input.tipMinor), saleId: sale.id },
          });

          return { appointment: completedAppt, sale, commissionMinor: Number(totalCommissionMinor) };
        });

        return serializeSafeJson(result);
      },
    });
  }

  async createPackage(db: TenantPrismaClient, input: CreateSalonPackageInput) {
    return db.salonPackage.create({
      data: {
        code: input.code,
        name: input.name,
        customerId: input.customerId,
        totalSessions: input.totalSessions,
        priceMinor: BigInt(input.priceMinor),
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      },
    });
  }

  async listPackages(db: TenantPrismaClient, customerId?: string) {
    return db.salonPackage.findMany({
      where: { customerId: customerId || undefined },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async redeemPackageSession(db: TenantPrismaClient, packageId: string) {
    return db.$transaction(async (tx) => {
      const pkg = await tx.salonPackage.findUnique({ where: { id: packageId } });
      if (!pkg) {
        throw new NotFoundException({ code: 'PACKAGE_NOT_FOUND', message: 'Salon package not found' });
      }
      if (pkg.status !== 'ACTIVE' || pkg.usedSessions >= pkg.totalSessions) {
        throw new ConflictException({
          code: 'PACKAGE_EXHAUSTED',
          message: 'Salon package has no remaining sessions.',
        });
      }
      if (pkg.expiresAt && pkg.expiresAt.getTime() < Date.now()) {
        await tx.salonPackage.update({ where: { id: pkg.id }, data: { status: 'EXPIRED' } });
        throw new ConflictException({ code: 'PACKAGE_EXPIRED', message: 'Salon package has expired.' });
      }
      const nextUsed = pkg.usedSessions + 1;
      return tx.salonPackage.update({
        where: { id: pkg.id },
        data: {
          usedSessions: nextUsed,
          status: nextUsed >= pkg.totalSessions ? 'EXHAUSTED' : 'ACTIVE',
        },
      });
    });
  }

  async getSalonAnalytics(db: TenantPrismaClient, branchId?: string) {
    const [appts, resources] = await Promise.all([
      db.salonAppointment.findMany({ where: { branchId: branchId || undefined } }),
      db.salonResource.findMany({ where: { branchId: branchId || undefined } }),
    ]);

    const resCounts = new Map<string, number>();
    let totalTipsMinor = 0n;
    for (const a of appts) {
      if (a.resourceId) resCounts.set(a.resourceId, (resCounts.get(a.resourceId) ?? 0) + 1);
      totalTipsMinor += a.tipMinor;
    }

    return {
      totalAppointments: appts.length,
      upcomingBooked: appts.filter((a) => a.status === 'BOOKED').length,
      completedAppointments: appts.filter((a) => a.status === 'COMPLETED').length,
      noShowCount: appts.filter((a) => a.status === 'NO_SHOW').length,
      totalTipsMinor: Number(totalTipsMinor),
      resourceUtilization: resources.map((r) => ({
        resourceId: r.id,
        name: r.name,
        resourceType: r.resourceType,
        bookingsCount: resCounts.get(r.id) ?? 0,
      })),
    };
  }

  /** SAL-02 — List configured salon services with duration, commission bps & consumable rules */
  async listSalonServices(db: TenantPrismaClient) {
    const items = await db.salonServiceItem.findMany({ orderBy: { updatedAt: 'desc' }, take: 100 });
    const varIds = items.map((i) => i.variantId);
    const variants = varIds.length
      ? await db.productVariant.findMany({ where: { id: { in: varIds } } })
      : [];
    const varMap = new Map(variants.map((v) => [v.id, v]));
    return serializeSafeJson(
      items.map((i) => ({
        ...i,
        variantName: varMap.get(i.variantId)?.name ?? i.variantId,
        sku: varMap.get(i.variantId)?.sku ?? '',
        basePriceMinor: Number(varMap.get(i.variantId)?.sellingPriceMinor ?? 0n),
      })),
    );
  }

  /** SAL-01 — Transactional recurring appointment booking series with per-slot lock verification */
  async bookRecurringSeries(params: {
    db: TenantPrismaClient;
    input: CreateRecurringSalonAppointmentInput;
    actorUserId: string;
  }) {
    const groupId = `REC-${Date.now().toString(36).toUpperCase()}`;
    const firstMs = new Date(params.input.firstStartsAt).getTime();
    const durationMs = params.input.durationMinutes * 60_000;
    const intervalMs = params.input.intervalDays * 86_400_000;

    return params.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`salon_appt_${params.input.branchId}`}))`;

      const created = [];
      for (let i = 0; i < params.input.occurrences; i++) {
        const startsAt = new Date(firstMs + i * intervalMs);
        const endsAt = new Date(startsAt.getTime() + durationMs);

        const overlapping = await tx.salonAppointment.findMany({
          where: {
            branchId: params.input.branchId,
            status: { in: ['BOOKED', 'CHECKED_IN', 'IN_SERVICE'] },
            startsAt: { lt: endsAt },
            endsAt: { gt: startsAt },
          },
        });
        for (const existing of overlapping) {
          if (params.input.resourceId && existing.resourceId === params.input.resourceId) {
            throw new ConflictException({
              code: 'RESOURCE_DOUBLE_BOOKED',
              message: `Occurrence ${i + 1} conflicts on selected resource (${existing.appointmentNumber}).`,
            });
          }
          if (existing.staffUserIds.some((id) => params.input.staffUserIds.includes(id))) {
            throw new ConflictException({
              code: 'STAFF_DOUBLE_BOOKED',
              message: `Occurrence ${i + 1} conflicts on assigned staff (${existing.appointmentNumber}).`,
            });
          }
        }

        const appt = await tx.salonAppointment.create({
          data: {
            appointmentNumber: `APT-${Date.now().toString(36).toUpperCase()}-${i + 1}`,
            branchId: params.input.branchId,
            customerId: params.input.customerId,
            resourceId: params.input.resourceId,
            staffUserIds: params.input.staffUserIds,
            serviceVariantIds: params.input.serviceVariantIds,
            startsAt,
            endsAt,
            recurrenceGroupId: groupId,
            recurrenceRule: `EVERY_${params.input.intervalDays}_DAYS_X_${params.input.occurrences}`,
            status: 'BOOKED',
            depositMinor: i === 0 ? BigInt(params.input.depositMinor) : 0n,
            notes: params.input.notes,
            createdById: params.actorUserId,
          },
        });
        created.push(appt);
      }
      return serializeSafeJson({ recurrenceGroupId: groupId, appointments: created });
    });
  }

  /** SAL-03 — Staff commission & tips statement */
  async getStaffCommissionsStatement(db: TenantPrismaClient) {
    const [commissions, users] = await Promise.all([
      db.salesCommission.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }),
      db.user.findMany({ select: { id: true, fullName: true, email: true } }),
    ]);
    const userMap = new Map(users.map((u) => [u.id, u]));
    const totalsByStaff = new Map<
      string,
      { staffUserId: string; staffName: string; earnedMinor: bigint; reversedMinor: bigint }
    >();
    for (const c of commissions) {
      const entry = totalsByStaff.get(c.staffUserId) ?? {
        staffUserId: c.staffUserId,
        staffName: userMap.get(c.staffUserId)?.fullName ?? c.staffUserId,
        earnedMinor: 0n,
        reversedMinor: 0n,
      };
      if (c.commissionMinor >= 0n) entry.earnedMinor += c.commissionMinor;
      else entry.reversedMinor += -c.commissionMinor;
      totalsByStaff.set(c.staffUserId, entry);
    }
    return serializeSafeJson(
      Array.from(totalsByStaff.values()).map((s) => ({
        staffUserId: s.staffUserId,
        staffName: s.staffName,
        earnedMinor: Number(s.earnedMinor),
        reversedMinor: Number(s.reversedMinor),
        netCommissionMinor: Number(s.earnedMinor - s.reversedMinor),
      })),
    );
  }

  /** SAL-04 — Client appointment & package history */
  async getClientVisitHistory(db: TenantPrismaClient, customerId: string) {
    const [appointments, packages] = await Promise.all([
      db.salonAppointment.findMany({
        where: { customerId },
        orderBy: { startsAt: 'desc' },
        take: 50,
      }),
      db.salonPackage.findMany({ where: { customerId }, orderBy: { createdAt: 'desc' } }),
    ]);
    return serializeSafeJson({ customerId, appointments, packages });
  }
}
