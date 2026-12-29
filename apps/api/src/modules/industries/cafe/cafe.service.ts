import { Injectable, NotFoundException } from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import type {
  CreateCafeQueueOrderInput,
  ToggleSoldOutInput,
  UpdateCafeQueueStatusInput,
} from '@nexora/validation';

/**
 * Product 09 — Café & Fast Food POS Service.
 * Reuses the Restaurant KDS/Modifier/Recipe engine without forcing table management.
 * Drives counter order numbers, customer collection boards, sold-out item locks,
 * packaging stock tracking, and peak-hour / prep-time analytics.
 */
@Injectable()
export class CafeService {
  async createQueueOrder(params: {
    db: TenantPrismaClient;
    input: CreateCafeQueueOrderInput;
    actorUserId: string;
  }) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const todayCount = await params.db.cafeOrderQueue.count({
      where: { branchId: params.input.branchId, queuedAt: { gte: startOfDay } },
    });
    const tokenNumber = `C-${String(todayCount + 1).padStart(3, '0')}`;

    const entry = await params.db.cafeOrderQueue.create({
      data: {
        tokenNumber,
        branchId: params.input.branchId,
        saleId: params.input.saleId,
        orderType: params.input.orderType,
        station: params.input.station,
        customerLabel: params.input.customerLabel,
        modifiersSummary: params.input.modifiersSummary,
        isPreOrder: params.input.isPreOrder,
        scheduledFor: params.input.scheduledFor ? new Date(params.input.scheduledFor) : null,
        status: 'PREPARING',
        notes: params.input.notes,
      },
    });

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'CAFE.QUEUE_ORDER_CREATED',
        entityType: 'CafeOrderQueue',
        entityId: entry.id,
        metadata: { tokenNumber, orderType: entry.orderType, station: entry.station },
      },
    });
    return entry;
  }

  async listQueue(db: TenantPrismaClient, branchId?: string, activeOnly = true) {
    return db.cafeOrderQueue.findMany({
      where: {
        branchId: branchId || undefined,
        ...(activeOnly ? { status: { in: ['PREPARING', 'READY'] } } : {}),
      },
      orderBy: { queuedAt: 'asc' },
      take: 100,
    });
  }

  /**
   * CAF-02 — Privacy-safe public customer collection display:
   * Strictly omits customer name/label and private order notes.
   */
  async getPublicCollectionDisplay(db: TenantPrismaClient, branchId?: string) {
    return db.cafeOrderQueue.findMany({
      where: {
        branchId: branchId || undefined,
        status: { in: ['PREPARING', 'READY'] },
      },
      select: {
        id: true,
        tokenNumber: true,
        orderType: true,
        status: true,
        queuedAt: true,
        readyAt: true,
      },
      orderBy: { queuedAt: 'asc' },
      take: 60,
    });
  }

  /** CAF-03 — Menu item sold-out availability list */
  async listMenuAvailability(db: TenantPrismaClient) {
    const items = await db.productVariant.findMany({
      where: { isActive: true },
      select: {
        id: true,
        sku: true,
        name: true,
        sellingPriceMinor: true,
        isSoldOut: true,
        isPackaging: true,
      },
      orderBy: { name: 'asc' },
      take: 100,
    });
    return items.map((i) => ({ ...i, sellingPriceMinor: Number(i.sellingPriceMinor) }));
  }

  async updateQueueStatus(params: {
    db: TenantPrismaClient;
    queueId: string;
    input: UpdateCafeQueueStatusInput;
    actorUserId: string;
  }) {
    const existing = await params.db.cafeOrderQueue.findUnique({ where: { id: params.queueId } });
    if (!existing) {
      throw new NotFoundException({ code: 'QUEUE_ORDER_NOT_FOUND', message: 'Café queue order not found' });
    }
    const now = new Date();
    const updated = await params.db.cafeOrderQueue.update({
      where: { id: existing.id },
      data: {
        status: params.input.status,
        readyAt: params.input.status === 'READY' && !existing.readyAt ? now : existing.readyAt,
        collectedAt:
          params.input.status === 'COLLECTED' && !existing.collectedAt ? now : existing.collectedAt,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'CAFE.QUEUE_STATUS_UPDATED',
        entityType: 'CafeOrderQueue',
        entityId: updated.id,
        metadata: { tokenNumber: updated.tokenNumber, status: updated.status },
      },
    });
    return updated;
  }

  async toggleVariantSoldOut(params: {
    db: TenantPrismaClient;
    variantId: string;
    input: ToggleSoldOutInput;
    actorUserId: string;
  }) {
    const existing = await params.db.productVariant.findUnique({ where: { id: params.variantId } });
    if (!existing) {
      throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Menu item variant not found' });
    }
    const updated = await params.db.productVariant.update({
      where: { id: existing.id },
      data: { isSoldOut: params.input.isSoldOut },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'CAFE.ITEM_SOLD_OUT_TOGGLED',
        entityType: 'ProductVariant',
        entityId: updated.id,
        metadata: { sku: updated.sku, isSoldOut: updated.isSoldOut },
      },
    });
    return updated;
  }

  async getCafeAnalytics(db: TenantPrismaClient, branchId?: string) {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [queueRows, sales, packaging] = await Promise.all([
      db.cafeOrderQueue.findMany({
        where: { branchId: branchId || undefined, queuedAt: { gte: since } },
      }),
      db.sale.findMany({
        where: {
          branchId: branchId || undefined,
          status: 'COMPLETED',
          completedAt: { gte: since },
        },
        select: { completedAt: true, grandTotalMinor: true },
      }),
      db.productVariant.findMany({
        where: { isPackaging: true, isActive: true },
        include: { balances: true },
      }),
    ]);

    let prepTotalMs = 0;
    let prepMeasured = 0;
    for (const q of queueRows) {
      if (q.readyAt) {
        prepTotalMs += Math.max(0, q.readyAt.getTime() - q.queuedAt.getTime());
        prepMeasured++;
      }
    }

    const hourly = new Map<number, { count: number; salesMinor: bigint }>();
    for (const s of sales) {
      if (!s.completedAt) continue;
      // Convert UTC to Asia/Colombo (+05:30) hour bucket
      const colomboMs = s.completedAt.getTime() + 5.5 * 3600_000;
      const hour = new Date(colomboMs).getUTCHours();
      const bucket = hourly.get(hour) ?? { count: 0, salesMinor: 0n };
      bucket.count += 1;
      bucket.salesMinor += s.grandTotalMinor;
      hourly.set(hour, bucket);
    }

    return {
      ordersQueued30d: queueRows.length,
      averagePrepSeconds: prepMeasured > 0 ? Math.round(prepTotalMs / prepMeasured / 1000) : 0,
      peakHours: Array.from(hourly.entries())
        .sort((a, b) => Number(b[1].salesMinor - a[1].salesMinor))
        .slice(0, 6)
        .map(([hour, v]) => ({
          hourLabel: `${String(hour).padStart(2, '0')}:00`,
          orderCount: v.count,
          salesMinor: Number(v.salesMinor),
        })),
      packagingStock: packaging.map((p) => ({
        variantId: p.id,
        sku: p.sku,
        name: p.name,
        onHand: p.balances.reduce((acc, b) => acc + Number(b.quantityOnHand.toString()), 0),
      })),
    };
  }
}
