import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { multiplyMinorByQuantity } from '@nexora/money';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import type { ReplayOfflineSyncInput } from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { SalesService } from '../sales/sales.service';

/**
 * Hiruna POS-08 — Restricted Emergency Offline Cash Sync Engine.
 *
 * Non-negotiable Safety Invariants:
 * 1. HARD BLOCK on Healthcare editions (pharmacy / clinic / HEALTHCARE environment) — zero offline PHI or regulated drug dispensing.
 * 2. CASH-ONLY offline policy — strictly rejects CARD, LANKA_QR, BANK_TRANSFER, CREDIT, CHEQUE, or unverified online payments.
 * 3. Device/terminal-scoped idempotent replay protection — replaying the same `clientQueueId` or `idempotencyKey` never duplicates sales.
 * 4. Bounded stock & amount policy — if stock is insufficient or shift is closed, records a `CONFLICT` with exact reason instead of silently forcing negative stock.
 */
@Injectable()
export class OfflineSyncService {
  constructor(private readonly salesService: SalesService) {}

  private isHealthcareTenant(tenant: TenantContext): boolean {
    return (
      tenant.environment === 'HEALTHCARE' ||
      tenant.productEditionCode === 'pharmacy' ||
      tenant.productEditionCode === 'clinic'
    );
  }

  async getPolicy(db: TenantPrismaClient, tenant: TenantContext) {
    if (this.isHealthcareTenant(tenant)) {
      return {
        allowed: false,
        code: 'HEALTHCARE_OFFLINE_PROHIBITED',
        reason:
          'Offline transaction queueing is strictly disabled for Pharmacy & Clinic healthcare editions to protect regulated stock and patient safety.',
        eligiblePaymentMethods: [] as string[],
        maxTxAmountMinor: 0,
        maxPendingCount: 0,
      };
    }

    const latestRule = await db.tenantPolicyRule.findFirst({ orderBy: { version: 'desc' } });
    const enabled = latestRule?.offlineCashEnabled ?? true;
    return {
      allowed: enabled,
      code: enabled ? 'OFFLINE_CASH_ELIGIBLE' : 'OFFLINE_DISABLED_BY_POLICY',
      reason: enabled
        ? 'Restricted to cash-only sales within policy limits. Online card/QR and healthcare transactions are never queued offline.'
        : 'Disabled by tenant business policy.',
      eligiblePaymentMethods: enabled ? ['CASH'] : [],
      maxTxAmountMinor: Number(latestRule?.offlineMaxTxAmountMinor ?? 2_500_000n),
      maxPendingCount: latestRule?.offlineMaxPendingCount ?? 50,
    };
  }

  async listRecords(db: TenantPrismaClient, branchId?: string, status?: string) {
    const items = await db.offlineSyncRecord.findMany({
      where: {
        branchId: branchId || undefined,
        status: status || undefined,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(items);
  }

  async replayQueue(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    input: ReplayOfflineSyncInput;
  }) {
    if (this.isHealthcareTenant(params.tenant)) {
      throw new ForbiddenException({
        code: 'HEALTHCARE_OFFLINE_PROHIBITED',
        message: 'Offline replay is strictly forbidden for Pharmacy & Clinic editions.',
      });
    }

    const policy = await this.getPolicy(params.db, params.tenant);
    if (!policy.allowed) {
      throw new ForbiddenException({
        code: policy.code,
        message: policy.reason,
      });
    }

    const results: Array<{
      clientQueueId: string;
      status: 'SYNCED' | 'CONFLICT' | 'REJECTED';
      replayed: boolean;
      saleId?: string;
      reason?: string;
    }> = [];

    for (const txItem of params.input.transactions) {
      // 1. Idempotent replay check — never duplicate a previously synced offline sale
      const existing = await params.db.offlineSyncRecord.findFirst({
        where: {
          OR: [
            { clientQueueId: txItem.clientQueueId },
            { idempotencyKey: txItem.idempotencyKey },
          ],
        },
      });
      if (existing && existing.status === 'SYNCED') {
        results.push({
          clientQueueId: txItem.clientQueueId,
          status: 'SYNCED',
          replayed: true,
          saleId: existing.syncedSaleId ?? undefined,
        });
        continue;
      }

      // 2. Enforce strictly CASH-only offline payments (reject CARD / LANKA_QR / unverified online payments)
      if (txItem.paymentMethod !== 'CASH') {
        const reason = `Offline payment method "${txItem.paymentMethod}" rejected: only CASH is permitted in emergency offline mode.`;
        await params.db.offlineSyncRecord.upsert({
          where: { clientQueueId: txItem.clientQueueId },
          create: {
            clientQueueId: txItem.clientQueueId,
            idempotencyKey: txItem.idempotencyKey,
            deviceId: params.input.deviceId,
            terminalId: txItem.terminalId,
            branchId: txItem.branchId,
            warehouseId: txItem.warehouseId,
            registerShiftId: txItem.registerShiftId,
            payloadJson: txItem as never,
            totalMinor: BigInt(txItem.tenderedMinor),
            status: 'REJECTED',
            conflictReason: reason,
            recordedOfflineAt: new Date(txItem.recordedOfflineAt),
          },
          update: { status: 'REJECTED', conflictReason: reason },
        });
        results.push({ clientQueueId: txItem.clientQueueId, status: 'REJECTED', replayed: false, reason });
        continue;
      }

      // 3. Authoritative server-side price calculation & bounded max amount check
      const variantIds = txItem.lines.map((l) => l.variantId);
      const variants = await params.db.productVariant.findMany({
        where: { id: { in: variantIds } },
      });
      const varMap = new Map(variants.map((v) => [v.id, v]));
      let serverGrossMinor = 0n;
      let missingVariant = false;
      for (const l of txItem.lines) {
        const v = varMap.get(l.variantId);
        if (!v) {
          missingVariant = true;
          break;
        }
        serverGrossMinor += multiplyMinorByQuantity(Number(v.sellingPriceMinor), l.quantityDecimal);
      }

      if (missingVariant) {
        const reason = 'One or more queued SKU variants no longer exist in catalogue.';
        await params.db.offlineSyncRecord.upsert({
          where: { clientQueueId: txItem.clientQueueId },
          create: {
            clientQueueId: txItem.clientQueueId,
            idempotencyKey: txItem.idempotencyKey,
            deviceId: params.input.deviceId,
            terminalId: txItem.terminalId,
            branchId: txItem.branchId,
            warehouseId: txItem.warehouseId,
            registerShiftId: txItem.registerShiftId,
            payloadJson: txItem as never,
            totalMinor: 0n,
            status: 'CONFLICT',
            conflictReason: reason,
            recordedOfflineAt: new Date(txItem.recordedOfflineAt),
          },
          update: { status: 'CONFLICT', conflictReason: reason },
        });
        results.push({ clientQueueId: txItem.clientQueueId, status: 'CONFLICT', replayed: false, reason });
        continue;
      }

      if (Number(serverGrossMinor) > policy.maxTxAmountMinor) {
        const reason = `Offline cash total (${Number(serverGrossMinor)} minor) exceeds policy ceiling (${policy.maxTxAmountMinor} minor).`;
        await params.db.offlineSyncRecord.upsert({
          where: { clientQueueId: txItem.clientQueueId },
          create: {
            clientQueueId: txItem.clientQueueId,
            idempotencyKey: txItem.idempotencyKey,
            deviceId: params.input.deviceId,
            terminalId: txItem.terminalId,
            branchId: txItem.branchId,
            warehouseId: txItem.warehouseId,
            registerShiftId: txItem.registerShiftId,
            payloadJson: txItem as never,
            totalMinor: serverGrossMinor,
            status: 'REJECTED',
            conflictReason: reason,
            recordedOfflineAt: new Date(txItem.recordedOfflineAt),
          },
          update: { status: 'REJECTED', conflictReason: reason },
        });
        results.push({ clientQueueId: txItem.clientQueueId, status: 'REJECTED', replayed: false, reason });
        continue;
      }

      // 4. Execute through authoritative SalesService.checkout (idempotent + bounded stock policy)
      try {
        const checkoutRes = await this.salesService.checkout({
          db: params.db,
          tenant: params.tenant,
          user: params.user,
          input: {
            idempotencyKey: txItem.idempotencyKey,
            branchId: txItem.branchId,
            warehouseId: txItem.warehouseId,
            terminalId: txItem.terminalId,
            registerShiftId: txItem.registerShiftId,
            customerId: txItem.customerId,
            applyPromotions: false,
            holdOnly: false,
            invoiceDiscount: { type: 'NONE' },
            serviceChargeBps: 0,
            cashRoundingUnitMinor: 0,
            notes: `[OFFLINE-SYNC:${params.input.deviceId}] ${txItem.notes ?? ''}`.trim(),
            lines: txItem.lines.map((l) => ({
              variantId: l.variantId,
              quantityDecimal: l.quantityDecimal,
              discount: { type: 'NONE' as const },
            })),
            payments: [
              {
                method: 'CASH',
                amountMinor: Math.max(txItem.tenderedMinor, Number(serverGrossMinor)),
                tenderedMinor: Math.max(txItem.tenderedMinor, Number(serverGrossMinor)),
              },
            ],
          },
        });
        const sale = checkoutRes.data;
        await params.db.offlineSyncRecord.upsert({
          where: { clientQueueId: txItem.clientQueueId },
          create: {
            clientQueueId: txItem.clientQueueId,
            idempotencyKey: txItem.idempotencyKey,
            deviceId: params.input.deviceId,
            terminalId: txItem.terminalId,
            branchId: txItem.branchId,
            warehouseId: txItem.warehouseId,
            registerShiftId: txItem.registerShiftId,
            payloadJson: txItem as never,
            totalMinor: BigInt(sale.grandTotalMinor),
            status: 'SYNCED',
            syncedSaleId: sale.id,
            recordedOfflineAt: new Date(txItem.recordedOfflineAt),
            syncedAt: new Date(),
          },
          update: {
            status: 'SYNCED',
            syncedSaleId: sale.id,
            conflictReason: null,
            syncedAt: new Date(),
          },
        });
        await params.db.auditEvent.create({
          data: {
            actorUserId: params.user.id,
            action: 'OFFLINE_SYNC.TRANSACTION_POSTED',
            entityType: 'OfflineSyncRecord',
            entityId: sale.id,
            metadata: {
              deviceId: params.input.deviceId,
              clientQueueId: txItem.clientQueueId,
              replayed: checkoutRes.replayed,
            },
          },
        });
        results.push({
          clientQueueId: txItem.clientQueueId,
          status: 'SYNCED',
          replayed: checkoutRes.replayed,
          saleId: sale.id,
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'Stock or register conflict during offline replay';
        await params.db.offlineSyncRecord.upsert({
          where: { clientQueueId: txItem.clientQueueId },
          create: {
            clientQueueId: txItem.clientQueueId,
            idempotencyKey: txItem.idempotencyKey,
            deviceId: params.input.deviceId,
            terminalId: txItem.terminalId,
            branchId: txItem.branchId,
            warehouseId: txItem.warehouseId,
            registerShiftId: txItem.registerShiftId,
            payloadJson: txItem as never,
            totalMinor: serverGrossMinor,
            status: 'CONFLICT',
            conflictReason: reason,
            recordedOfflineAt: new Date(txItem.recordedOfflineAt),
          },
          update: { status: 'CONFLICT', conflictReason: reason },
        });
        results.push({
          clientQueueId: txItem.clientQueueId,
          status: 'CONFLICT',
          replayed: false,
          reason,
        });
      }
    }

    return { deviceId: params.input.deviceId, results };
  }

  async discardConflict(params: {
    db: TenantPrismaClient;
    recordId: string;
    actorUserId: string;
    reason: string;
  }) {
    const rec = await params.db.offlineSyncRecord.findUnique({ where: { id: params.recordId } });
    if (!rec) {
      throw new NotFoundException({ code: 'OFFLINE_RECORD_NOT_FOUND', message: 'Offline sync record not found' });
    }
    const updated = await params.db.offlineSyncRecord.update({
      where: { id: rec.id },
      data: {
        status: 'DISCARDED',
        conflictReason: `Discarded: ${params.reason}`,
        resolvedById: params.actorUserId,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'OFFLINE_SYNC.CONFLICT_DISCARDED',
        entityType: 'OfflineSyncRecord',
        entityId: rec.id,
        metadata: { clientQueueId: rec.clientQueueId, reason: params.reason },
      },
    });
    return serializeSafeJson(updated);
  }
}
