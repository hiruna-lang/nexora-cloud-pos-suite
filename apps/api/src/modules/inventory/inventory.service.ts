import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  StockMovementType,
  TenantPrisma,
  TenantPrismaClient,
} from '@nexora/db-tenant';
import {
  calculateWeightedAverageCostMinor,
  formatQuantityScaled,
  parseQuantityScaled,
} from '@nexora/money';
import type {
  CreateStockCountInput,
  CreateStockTransferInput,
  StockAdjustmentInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';

@Injectable()
export class InventoryService {
  constructor(private readonly idempotency: IdempotencyService) {}

  /**
   * Authoritative transactional stock mutation with PostgreSQL row-level locking
   * (`SELECT ... FOR UPDATE`) to prevent two concurrent cashiers from overselling
   * the final available unit.
   */
  async applyStockDeltaTx(params: {
    tx: TenantPrisma.TransactionClient;
    warehouseId: string;
    variantId: string;
    quantityDeltaDecimal: string;
    movementType: StockMovementType;
    unitCostMinor?: number;
    allowNegativeStock: boolean;
    referenceType?: string;
    referenceId?: string;
    notes?: string;
    actorUserId: string;
  }): Promise<{ balanceAfterDecimal: string; weightedAvgCostMinor: number }> {
    const deltaScaled = parseQuantityScaled(params.quantityDeltaDecimal);
    if (deltaScaled === 0n) {
      throw new BadRequestException({ code: 'ZERO_STOCK_DELTA', message: 'Stock delta cannot be zero' });
    }

    // Ensure balance row exists before row lock
    await params.tx.inventoryBalance.upsert({
      where: {
        warehouseId_variantId: {
          warehouseId: params.warehouseId,
          variantId: params.variantId,
        },
      },
      create: {
        warehouseId: params.warehouseId,
        variantId: params.variantId,
        quantityOnHand: '0',
        weightedAvgCostMinor: BigInt(params.unitCostMinor ?? 0),
      },
      update: {},
    });

    // Lock the balance row inside the active PostgreSQL transaction
    const lockedRows = await params.tx.$queryRaw<
      Array<{ id: string; quantityOnHand: string; weightedAvgCostMinor: bigint }>
    >`SELECT id, "quantityOnHand"::text AS "quantityOnHand", "weightedAvgCostMinor"
       FROM inventory_balances
       WHERE "warehouseId" = ${params.warehouseId} AND "variantId" = ${params.variantId}
       FOR UPDATE`;

    const current = lockedRows[0];
    if (!current) {
      throw new ConflictException({
        code: 'INVENTORY_ROW_MISSING',
        message: 'Could not acquire inventory lock',
      });
    }

    const currentQtyScaled = parseQuantityScaled(current.quantityOnHand);
    const nextQtyScaled = currentQtyScaled + deltaScaled;

    if (nextQtyScaled < 0n && !params.allowNegativeStock) {
      throw new ConflictException({
        code: 'INSUFFICIENT_STOCK',
        message: `Insufficient stock: available ${formatQuantityScaled(currentQtyScaled)}, requested change ${params.quantityDeltaDecimal}`,
      });
    }

    let nextAvgCostMinor = Number(current.weightedAvgCostMinor);
    if (deltaScaled > 0n && params.unitCostMinor !== undefined) {
      nextAvgCostMinor = calculateWeightedAverageCostMinor({
        existingQtyDecimal: current.quantityOnHand,
        existingAvgCostMinor: nextAvgCostMinor,
        receivedQtyDecimal: params.quantityDeltaDecimal,
        receivedUnitCostMinor: params.unitCostMinor,
      });
    }

    const balanceAfterDecimal = formatQuantityScaled(nextQtyScaled);

    await params.tx.inventoryBalance.update({
      where: { id: current.id },
      data: {
        quantityOnHand: balanceAfterDecimal,
        weightedAvgCostMinor: BigInt(nextAvgCostMinor),
      },
    });

    await params.tx.stockMovement.create({
      data: {
        warehouseId: params.warehouseId,
        variantId: params.variantId,
        movementType: params.movementType,
        quantityDelta: params.quantityDeltaDecimal,
        balanceAfter: balanceAfterDecimal,
        unitCostMinor: BigInt(params.unitCostMinor ?? nextAvgCostMinor),
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        notes: params.notes,
        createdById: params.actorUserId,
      },
    });

    return { balanceAfterDecimal, weightedAvgCostMinor: nextAvgCostMinor };
  }

  async listBalances(params: {
    db: TenantPrismaClient;
    warehouseId?: string;
    lowStockOnly?: boolean;
    page: number;
    pageSize: number;
  }) {
    const where = {
      ...(params.warehouseId ? { warehouseId: params.warehouseId } : {}),
    };
    const [total, balances] = await Promise.all([
      params.db.inventoryBalance.count({ where }),
      params.db.inventoryBalance.findMany({
        where,
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          variant: {
            select: {
              id: true,
              sku: true,
              name: true,
              sellingPriceMinor: true,
              reorderLevel: true,
              product: { select: { name: true, itemType: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    const filtered = params.lowStockOnly
      ? balances.filter(
          (b) => parseQuantityScaled(b.quantityOnHand.toString()) <= parseQuantityScaled(b.variant.reorderLevel.toString()),
        )
      : balances;

    return serializeSafeJson({
      items: filtered,
      total: params.lowStockOnly ? filtered.length : total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    });
  }

  async listMovements(params: {
    db: TenantPrismaClient;
    warehouseId?: string;
    variantId?: string;
    page: number;
    pageSize: number;
  }) {
    const where = {
      ...(params.warehouseId ? { warehouseId: params.warehouseId } : {}),
      ...(params.variantId ? { variantId: params.variantId } : {}),
    };
    const [total, items] = await Promise.all([
      params.db.stockMovement.count({ where }),
      params.db.stockMovement.findMany({
        where,
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
        include: {
          warehouse: { select: { code: true, name: true } },
          variant: { select: { sku: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return serializeSafeJson({
      items,
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    });
  }

  async recordAdjustment(params: {
    db: TenantPrismaClient;
    input: StockAdjustmentInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: 'INVENTORY_ADJUSTMENT',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const settings = await params.db.tenantSettings.findFirst();
        const result = await params.db.$transaction(async (tx) => {
          const updated = await this.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: params.input.variantId,
            quantityDeltaDecimal: params.input.quantityDeltaDecimal,
            movementType: params.input.movementType,
            allowNegativeStock: settings?.allowNegativeStock ?? false,
            referenceType: 'MANUAL_ADJUSTMENT',
            notes: params.input.reason,
            actorUserId: params.actorUserId,
          });
          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'INVENTORY.ADJUSTED',
              entityType: 'InventoryBalance',
              entityId: params.input.variantId,
              metadata: {
                warehouseId: params.input.warehouseId,
                delta: params.input.quantityDeltaDecimal,
                reason: params.input.reason,
              },
            },
          });
          return updated;
        });
        return serializeSafeJson(result);
      },
    });
  }

  // --- Branch-to-Branch / Warehouse Stock Transfers ---

  async listTransfers(db: TenantPrismaClient, branchIds: string[]) {
    const items = await db.stockTransfer.findMany({
      where: {
        OR: [
          { fromWarehouse: { branchId: { in: branchIds } } },
          { toWarehouse: { branchId: { in: branchIds } } },
        ],
      },
      include: {
        fromWarehouse: { select: { code: true, name: true } },
        toWarehouse: { select: { code: true, name: true } },
        lines: true,
      },
      orderBy: { dispatchedAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(items);
  }

  async dispatchTransfer(params: {
    db: TenantPrismaClient;
    input: CreateStockTransferInput;
    actorUserId: string;
  }) {
    if (params.input.fromWarehouseId === params.input.toWarehouseId) {
      throw new BadRequestException({
        code: 'SAME_WAREHOUSE_TRANSFER',
        message: 'Source and destination warehouses must differ',
      });
    }
    return this.idempotency.execute({
      db: params.db,
      scope: 'STOCK_TRANSFER',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const settings = await params.db.tenantSettings.findFirst();
        const transferNumber = `TRF-${Date.now().toString().slice(-7)}`;
        const created = await params.db.$transaction(async (tx) => {
          const trf = await tx.stockTransfer.create({
            data: {
              transferNumber,
              idempotencyKey: params.input.idempotencyKey,
              fromWarehouseId: params.input.fromWarehouseId,
              toWarehouseId: params.input.toWarehouseId,
              status: 'DISPATCHED',
              notes: params.input.notes,
              dispatchedById: params.actorUserId,
              lines: {
                create: params.input.lines.map((l) => ({
                  variantId: l.variantId,
                  quantity: l.quantityDecimal,
                })),
              },
            },
            include: { lines: true },
          });
          for (const line of params.input.lines) {
            await this.applyStockDeltaTx({
              tx,
              warehouseId: params.input.fromWarehouseId,
              variantId: line.variantId,
              quantityDeltaDecimal: `-${line.quantityDecimal}`,
              movementType: 'TRANSFER_OUT',
              allowNegativeStock: settings?.allowNegativeStock ?? false,
              referenceType: 'StockTransfer',
              referenceId: trf.id,
              notes: `Transfer out ${transferNumber}`,
              actorUserId: params.actorUserId,
            });
          }
          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'INVENTORY.TRANSFER_DISPATCHED',
              entityType: 'StockTransfer',
              entityId: trf.id,
              metadata: { transferNumber },
            },
          });
          return trf;
        });
        return serializeSafeJson(created);
      },
    });
  }

  async receiveTransfer(db: TenantPrismaClient, transferId: string, actorUserId: string) {
    const trf = await db.stockTransfer.findUnique({
      where: { id: transferId },
      include: { lines: true },
    });
    if (!trf || trf.status !== 'DISPATCHED') {
      throw new BadRequestException({
        code: 'TRANSFER_NOT_DISPATCHED',
        message: 'Only DISPATCHED stock transfers can be received',
      });
    }
    const updated = await db.$transaction(async (tx) => {
      for (const line of trf.lines) {
        await this.applyStockDeltaTx({
          tx,
          warehouseId: trf.toWarehouseId,
          variantId: line.variantId,
          quantityDeltaDecimal: line.quantity.toString(),
          movementType: 'TRANSFER_IN',
          allowNegativeStock: false,
          referenceType: 'StockTransfer',
          referenceId: trf.id,
          notes: `Transfer in ${trf.transferNumber}`,
          actorUserId,
        });
      }
      const next = await tx.stockTransfer.update({
        where: { id: trf.id },
        data: { status: 'RECEIVED', receivedById: actorUserId, receivedAt: new Date() },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId,
          action: 'INVENTORY.TRANSFER_RECEIVED',
          entityType: 'StockTransfer',
          entityId: trf.id,
        },
      });
      return next;
    });
    return serializeSafeJson(updated);
  }

  // --- Physical & Cycle Stock Counts with Manager Discrepancy Approval ---

  async listStockCounts(db: TenantPrismaClient, branchIds: string[], warehouseId?: string) {
    const items = await db.stockCount.findMany({
      where: {
        warehouse: { branchId: { in: branchIds } },
        ...(warehouseId ? { warehouseId } : {}),
      },
      include: {
        warehouse: { select: { code: true, name: true } },
        lines: true,
      },
      orderBy: { countedAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(items);
  }

  async createStockCount(params: {
    db: TenantPrismaClient;
    input: CreateStockCountInput;
    actorUserId: string;
  }) {
    const balances = await params.db.inventoryBalance.findMany({
      where: {
        warehouseId: params.input.warehouseId,
        variantId: { in: params.input.lines.map((l) => l.variantId) },
      },
    });
    const balMap = new Map(balances.map((b) => [b.variantId, b.quantityOnHand.toString()]));
    const countNumber = `CNT-${Date.now().toString().slice(-7)}`;

    const created = await params.db.stockCount.create({
      data: {
        countNumber,
        warehouseId: params.input.warehouseId,
        countType: params.input.countType,
        status: 'PENDING_APPROVAL',
        notes: params.input.notes,
        countedById: params.actorUserId,
        lines: {
          create: params.input.lines.map((line) => {
            const sysStr = balMap.get(line.variantId) ?? '0';
            const discScaled =
              parseQuantityScaled(line.countedQtyDecimal) - parseQuantityScaled(sysStr);
            return {
              variantId: line.variantId,
              systemQty: sysStr,
              countedQty: line.countedQtyDecimal,
              discrepancyQty: formatQuantityScaled(discScaled),
              notes: line.notes,
            };
          }),
        },
      },
      include: { lines: true },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'INVENTORY.STOCK_COUNT_SUBMITTED',
        entityType: 'StockCount',
        entityId: created.id,
        metadata: { countNumber, countType: params.input.countType },
      },
    });
    return serializeSafeJson(created);
  }

  async approveStockCount(db: TenantPrismaClient, countId: string, approverUserId: string) {
    const count = await db.stockCount.findUnique({
      where: { id: countId },
      include: { lines: true },
    });
    if (!count || count.status !== 'PENDING_APPROVAL') {
      throw new NotFoundException({
        code: 'STOCK_COUNT_NOT_PENDING',
        message: 'Pending stock count not found',
      });
    }
    const settings = await db.tenantSettings.findFirst();
    const updated = await db.$transaction(async (tx) => {
      for (const line of count.lines) {
        const deltaScaled = parseQuantityScaled(line.discrepancyQty.toString());
        if (deltaScaled !== 0n) {
          await this.applyStockDeltaTx({
            tx,
            warehouseId: count.warehouseId,
            variantId: line.variantId,
            quantityDeltaDecimal: line.discrepancyQty.toString(),
            movementType: 'ADJUSTMENT',
            allowNegativeStock: settings?.allowNegativeStock ?? false,
            referenceType: 'StockCount',
            referenceId: count.id,
            notes: `Approved ${count.countType} stock count ${count.countNumber}`,
            actorUserId: approverUserId,
          });
        }
      }
      const next = await tx.stockCount.update({
        where: { id: count.id },
        data: { status: 'APPROVED', approvedById: approverUserId, approvedAt: new Date() },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: approverUserId,
          action: 'INVENTORY.STOCK_COUNT_APPROVED',
          entityType: 'StockCount',
          entityId: count.id,
          metadata: { countNumber: count.countNumber, lines: count.lines.length },
        },
      });
      return next;
    });
    return serializeSafeJson(updated);
  }
}
