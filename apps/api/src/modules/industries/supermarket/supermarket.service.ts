import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import {
  formatQuantityScaled,
  multiplyMinorByQuantity,
  parseQuantityScaled,
  QUANTITY_SCALE,
} from '@nexora/money';
import { PERMISSIONS } from '@nexora/permissions';
import type {
  ConfigureSupermarketProductInput,
  ConvertPackToUnitsInput,
  RecordShrinkageInput,
  ScaleBarcodeConfigInput,
  SupermarketFefoDeductInput,
} from '@nexora/validation';
import { CryptoService } from '../../../common/crypto/crypto.service';
import { serializeSafeJson } from '../../../common/filters/global-exception.filter';
import { applyScheduledPrices } from '../../../common/pricing/scheduled-price';
import { verifyApprover } from '../../../common/crypto/verify-approver';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { InventoryService } from '../../inventory/inventory.service';

export interface ScaleBarcodeConfig {
  weightPrefix: string;
  pricePrefix: string;
  itemDigits: number;
  valueDigits: number;
  weightDecimals: number;
  priceDecimals: number;
}

const DEFAULT_SCALE_CONFIG: ScaleBarcodeConfig = {
  weightPrefix: '20',
  pricePrefix: '21',
  itemDigits: 5,
  valueDigits: 5,
  weightDecimals: 3,
  priceDecimals: 2,
};

@Injectable()
export class SupermarketService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
    private readonly crypto: CryptoService,
  ) {}

  async getScaleConfig(db: TenantPrismaClient): Promise<ScaleBarcodeConfig> {
    const settings = await db.tenantSettings.findFirst();
    const raw = (settings?.scaleBarcodeConfig ?? {}) as Partial<ScaleBarcodeConfig>;
    return { ...DEFAULT_SCALE_CONFIG, ...raw };
  }

  async updateScaleConfig(params: {
    db: TenantPrismaClient;
    input: ScaleBarcodeConfigInput;
    actorUserId: string;
  }) {
    const settings = await params.db.tenantSettings.findFirst();
    if (!settings) {
      throw new NotFoundException({ code: 'SETTINGS_NOT_FOUND', message: 'Tenant settings missing' });
    }
    const updated = await params.db.tenantSettings.update({
      where: { id: settings.id },
      data: { scaleBarcodeConfig: params.input },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'SUPERMARKET.SCALE_CONFIG_UPDATED',
        entityType: 'TenantSettings',
        entityId: settings.id,
        metadata: params.input,
      },
    });
    return updated.scaleBarcodeConfig;
  }

  async configureProduct(params: {
    db: TenantPrismaClient;
    productId: string;
    input: ConfigureSupermarketProductInput;
    actorUserId: string;
  }) {
    const updated = await params.db.product.update({
      where: { id: params.productId },
      data: params.input,
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'SUPERMARKET.PRODUCT_CONFIGURED',
        entityType: 'Product',
        entityId: params.productId,
        metadata: params.input,
      },
    });
    return serializeSafeJson(updated);
  }

  /**
   * High-speed unified Supermarket lane lookup:
   * 1. Parses configurable weight-embedded & price-embedded weighing-scale EAN-13 barcodes.
   * 2. Supports direct PLU lookup (e.g. `4011`).
   * 3. Supports standard EAN/UPC barcode or SKU scan.
   * Returns authoritative item price, parsed weight/quantity, and next eligible FEFO batch.
   */
  async scanLaneCode(db: TenantPrismaClient, warehouseId: string, rawCode: string) {
    const code = rawCode.trim();
    const cfg = await this.getScaleConfig(db);

    let embeddedMode: 'WEIGHT' | 'PRICE' | null = null;
    let parsedPlu: string | null = null;
    let parsedWeightDecimal: string | null = null;
    let parsedEmbeddedPriceMinor: number | null = null;

    if (/^\d{12,13}$/.test(code)) {
      const prefix = code.slice(0, 2);
      const itemPart = code.slice(2, 2 + cfg.itemDigits);
      const valPart = code.slice(2 + cfg.itemDigits, 2 + cfg.itemDigits + cfg.valueDigits);
      const valInt = Number(valPart);

      if (prefix === cfg.weightPrefix && Number.isFinite(valInt) && valInt > 0) {
        embeddedMode = 'WEIGHT';
        parsedPlu = itemPart;
        const divisor = 10 ** cfg.weightDecimals;
        parsedWeightDecimal = (valInt / divisor).toFixed(cfg.weightDecimals);
      } else if (prefix === cfg.pricePrefix && Number.isFinite(valInt) && valInt > 0) {
        embeddedMode = 'PRICE';
        parsedPlu = itemPart;
        // Price embedded value scaled to minor units (cents)
        parsedEmbeddedPriceMinor = cfg.priceDecimals === 2 ? valInt : valInt * 10 ** (2 - cfg.priceDecimals);
      }
    }

    const includeSpec = {
      product: { include: { taxRule: true, category: true } },
      barcodes: true,
      balances: { where: { warehouseId } },
      batches: {
        where: {
          warehouseId,
          isQuarantined: false,
          isRecalled: false,
          quantityOnHand: { gt: 0 },
          OR: [{ expiryDate: null }, { expiryDate: { gt: new Date() } }],
        },
        orderBy: [{ expiryDate: 'asc' as const }],
        take: 3,
      },
    };

    let variant = null;
    if (parsedPlu) {
      const trimmedPlu = parsedPlu.replace(/^0+/, '') || parsedPlu;
      const prod = await db.product.findFirst({
        where: {
          isActive: true,
          OR: [{ pluCode: parsedPlu }, { pluCode: trimmedPlu }],
        },
        include: { variants: { where: { isActive: true }, take: 1, include: includeSpec } },
      });
      variant = prod?.variants[0] ?? null;
    }

    if (!variant) {
      // Direct PLU lookup
      const pluProd = await db.product.findFirst({
        where: { isActive: true, pluCode: code },
        include: { variants: { where: { isActive: true }, take: 1, include: includeSpec } },
      });
      variant = pluProd?.variants[0] ?? null;
    }

    if (!variant) {
      // Standard barcode or SKU lookup
      const bc = await db.productBarcode.findUnique({
        where: { barcode: code },
        include: { variant: { include: includeSpec } },
      });
      variant = bc?.variant ?? null;
    }

    if (!variant) {
      variant = await db.productVariant.findUnique({
        where: { sku: code.toUpperCase() },
        include: includeSpec,
      });
    }

    if (!variant || !variant.isActive || !variant.product.isActive) {
      throw new NotFoundException({
        code: 'LANE_ITEM_NOT_FOUND',
        message: `No active product matches barcode, PLU, or SKU "${code}"`,
      });
    }

    [variant] = await applyScheduledPrices(db, { warehouseId }, [variant]);
    if (!variant) throw new NotFoundException({ code: 'LANE_ITEM_NOT_FOUND', message: 'Not found' });

    // Compute decimal weight from price-embedded label if price mode
    let quantityDecimal = parsedWeightDecimal ?? '1';
    if (embeddedMode === 'PRICE' && parsedEmbeddedPriceMinor && Number(variant.sellingPriceMinor) > 0) {
      const unitMinor = BigInt(variant.sellingPriceMinor);
      const qtyScaled = (BigInt(parsedEmbeddedPriceMinor) * QUANTITY_SCALE + unitMinor / 2n) / unitMinor;
      quantityDecimal = formatQuantityScaled(qtyScaled);
    }

    return serializeSafeJson({
      scanMode: embeddedMode ?? (variant.product.pluCode === code ? 'PLU' : 'BARCODE'),
      quantityDecimal,
      embeddedPriceMinor: parsedEmbeddedPriceMinor,
      variant,
      fefoBatch: variant.batches[0] ?? null,
    });
  }

  // --- Batch Inventory, FEFO Deduction, Quarantine & Near-Expiry Alerts ---

  async listBatches(db: TenantPrismaClient, warehouseId: string, nearExpiryDays = 30) {
    const now = new Date();
    const alertCutoff = new Date(now.getTime() + nearExpiryDays * 86_400_000);
    const batches = await db.inventoryBatch.findMany({
      where: { warehouseId },
      include: {
        variant: {
          select: { id: true, sku: true, name: true, product: { select: { department: true } } },
        },
      },
      orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }],
      take: 300,
    });

    return serializeSafeJson(
      batches.map((b) => {
        const isExpired = Boolean(b.expiryDate && b.expiryDate <= now);
        const isNearExpiry = Boolean(b.expiryDate && !isExpired && b.expiryDate <= alertCutoff);
        return {
          ...b,
          isExpired,
          isNearExpiry,
          sellable: !b.isQuarantined && !b.isRecalled && !isExpired && Number(b.quantityOnHand) > 0,
        };
      }),
    );
  }

  async updateBatchRestriction(params: {
    db: TenantPrismaClient;
    batchId: string;
    isQuarantined?: boolean;
    isRecalled?: boolean;
    actorUserId: string;
  }) {
    const updated = await params.db.inventoryBatch.update({
      where: { id: params.batchId },
      data: {
        ...(params.isQuarantined !== undefined ? { isQuarantined: params.isQuarantined } : {}),
        ...(params.isRecalled !== undefined ? { isRecalled: params.isRecalled } : {}),
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'INVENTORY.BATCH_RESTRICTION_UPDATED',
        entityType: 'InventoryBatch',
        entityId: updated.id,
        metadata: { isQuarantined: updated.isQuarantined, isRecalled: updated.isRecalled },
      },
    });
    return serializeSafeJson(updated);
  }

  /**
   * Strict FEFO (First-Expired, First-Out) Batch Deduction.
   * Hard-blocks expired, quarantined, and recalled batches from normal sales.
   */
  async deductFefoBatchStock(params: {
    db: TenantPrismaClient;
    input: SupermarketFefoDeductInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: 'SUPERMARKET_FEFO_DEDUCT',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const now = new Date();
        const result = await params.db.$transaction(async (tx) => {
          // Lock candidate batches ordered earliest expiryDate first (FEFO)
          const lockedBatches = await tx.$queryRaw<
            Array<{
              id: string;
              batchNumber: string;
              expiryDate: Date | null;
              quantityOnHand: string;
              isQuarantined: boolean;
              isRecalled: boolean;
            }>
          >`SELECT id, "batchNumber", "expiryDate", "quantityOnHand"::text AS "quantityOnHand",
                   "isQuarantined", "isRecalled"
             FROM inventory_batches
             WHERE "warehouseId" = ${params.input.warehouseId}
               AND "variantId" = ${params.input.variantId}
               AND "quantityOnHand" > 0
             ORDER BY "expiryDate" ASC NULLS LAST, "createdAt" ASC
             FOR UPDATE`;

          const eligible = lockedBatches.filter(
            (b) =>
              !b.isQuarantined &&
              !b.isRecalled &&
              (b.expiryDate === null || b.expiryDate.getTime() > now.getTime()),
          );

          let remainingScaled = parseQuantityScaled(params.input.quantityDecimal);
          const totalEligibleScaled = eligible.reduce(
            (sum, b) => sum + parseQuantityScaled(b.quantityOnHand),
            0n,
          );
          if (totalEligibleScaled < remainingScaled) {
            throw new ConflictException({
              code: 'EXPIRED_OR_QUARANTINED_STOCK_BLOCKED',
              message:
                'Insufficient non-expired, non-quarantined batch stock available for FEFO selection',
            });
          }

          const allocations: Array<{ batchId: string; batchNumber: string; deductedDecimal: string }> =
            [];
          for (const batch of eligible) {
            if (remainingScaled <= 0n) break;
            const availScaled = parseQuantityScaled(batch.quantityOnHand);
            const takeScaled = availScaled >= remainingScaled ? remainingScaled : availScaled;
            const nextBatchQty = formatQuantityScaled(availScaled - takeScaled);
            await tx.inventoryBatch.update({
              where: { id: batch.id },
              data: { quantityOnHand: nextBatchQty },
            });
            allocations.push({
              batchId: batch.id,
              batchNumber: batch.batchNumber,
              deductedDecimal: formatQuantityScaled(takeScaled),
            });
            remainingScaled -= takeScaled;
          }

          await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: params.input.variantId,
            quantityDeltaDecimal: `-${params.input.quantityDecimal}`,
            movementType: 'SALE',
            allowNegativeStock: false,
            referenceType: 'FEFO_BATCH_SALE',
            referenceId: params.input.referenceId,
            notes: `FEFO batches: ${allocations.map((a) => `${a.batchNumber}(${a.deductedDecimal})`).join(', ')}`,
            actorUserId: params.actorUserId,
          });

          return { allocations };
        });

        return serializeSafeJson(result);
      },
    });
  }

  // --- Pack to Individual Unit Conversion ---

  async convertPackToUnits(params: {
    db: TenantPrismaClient;
    input: ConvertPackToUnitsInput;
    actorUserId: string;
  }) {
    if (params.input.packVariantId === params.input.unitVariantId) {
      throw new BadRequestException({
        code: 'SAME_VARIANT_CONVERSION',
        message: 'Pack and individual unit variants must differ',
      });
    }
    return this.idempotency.execute({
      db: params.db,
      scope: 'SUPERMARKET_PACK_CONVERT',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const res = await params.db.$transaction(async (tx) => {
          const packsScaled = parseQuantityScaled(params.input.packsToOpenDecimal);
          const unitsCreatedScaled = packsScaled * BigInt(params.input.unitsPerPack);
          const unitsCreatedDecimal = formatQuantityScaled(unitsCreatedScaled);

          const packOut = await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: params.input.packVariantId,
            quantityDeltaDecimal: `-${params.input.packsToOpenDecimal}`,
            movementType: 'ADJUSTMENT',
            allowNegativeStock: false,
            referenceType: 'PACK_BREAK',
            notes: `Opened ${params.input.packsToOpenDecimal} pack(s) into ${unitsCreatedDecimal} units`,
            actorUserId: params.actorUserId,
          });

          const unitCostMinor = Math.round(
            packOut.weightedAvgCostMinor / params.input.unitsPerPack,
          );
          const unitIn = await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: params.input.unitVariantId,
            quantityDeltaDecimal: unitsCreatedDecimal,
            movementType: 'ADJUSTMENT',
            unitCostMinor,
            allowNegativeStock: false,
            referenceType: 'PACK_BREAK',
            notes: `Created from ${params.input.packsToOpenDecimal} pack(s)`,
            actorUserId: params.actorUserId,
          });

          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'SUPERMARKET.PACK_CONVERTED',
              entityType: 'InventoryBalance',
              entityId: params.input.unitVariantId,
              metadata: {
                packsOpened: params.input.packsToOpenDecimal,
                unitsCreated: unitsCreatedDecimal,
              },
            },
          });

          return {
            packBalanceAfter: packOut.balanceAfterDecimal,
            unitBalanceAfter: unitIn.balanceAfterDecimal,
            unitsCreatedDecimal,
          };
        });
        return serializeSafeJson(res);
      },
    });
  }

  // --- Shrinkage (Damaged / Expired / Theft / Spoilage) ---

  async listShrinkage(db: TenantPrismaClient, warehouseId?: string) {
    const items = await db.shrinkageRecord.findMany({
      where: warehouseId ? { warehouseId } : undefined,
      orderBy: { recordedAt: 'desc' },
      take: 150,
    });
    const variants = await db.productVariant.findMany({
      where: { id: { in: items.map((i) => i.variantId) } },
      select: { id: true, name: true },
    });
    const names = new Map(variants.map((v) => [v.id, v.name]));
    return serializeSafeJson(
      items.map((i) => ({ ...i, variantName: names.get(i.variantId) ?? '' })),
    );
  }

  async recordShrinkage(params: {
    db: TenantPrismaClient;
    input: RecordShrinkageInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: 'SUPERMARKET_SHRINKAGE',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const created = await params.db.$transaction(async (tx) => {
          const bal = await tx.inventoryBalance.findUnique({
            where: {
              warehouseId_variantId: {
                warehouseId: params.input.warehouseId,
                variantId: params.input.variantId,
              },
            },
          });
          const unitCostMinor = Number(bal?.weightedAvgCostMinor ?? 0n);
          const costBig = multiplyMinorByQuantity(unitCostMinor, params.input.quantityDecimal);

          await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: params.input.variantId,
            quantityDeltaDecimal: `-${params.input.quantityDecimal}`,
            movementType: 'WASTAGE',
            allowNegativeStock: false,
            referenceType: `SHRINKAGE_${params.input.category}`,
            notes: params.input.reason,
            actorUserId: params.actorUserId,
          });

          if (params.input.batchId) {
            const batch = await tx.inventoryBatch.findUnique({ where: { id: params.input.batchId } });
            if (batch) {
              const rem =
                parseQuantityScaled(batch.quantityOnHand.toString()) -
                parseQuantityScaled(params.input.quantityDecimal);
              await tx.inventoryBatch.update({
                where: { id: batch.id },
                data: { quantityOnHand: formatQuantityScaled(rem < 0n ? 0n : rem) },
              });
            }
          }

          const rec = await tx.shrinkageRecord.create({
            data: {
              warehouseId: params.input.warehouseId,
              variantId: params.input.variantId,
              batchId: params.input.batchId,
              category: params.input.category,
              quantity: params.input.quantityDecimal,
              costMinor: costBig,
              reason: params.input.reason,
              recordedById: params.actorUserId,
            },
          });
          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'SUPERMARKET.SHRINKAGE_RECORDED',
              entityType: 'ShrinkageRecord',
              entityId: rec.id,
              metadata: { category: rec.category, costMinor: Number(costBig) },
            },
          });
          return rec;
        });
        return serializeSafeJson(created);
      },
    });
  }

  // --- Automatic Reorder Suggestions ---

  async getReorderSuggestions(db: TenantPrismaClient, warehouseId: string) {
    const balances = await db.inventoryBalance.findMany({
      where: { warehouseId },
      include: {
        variant: {
          include: { product: { select: { name: true, department: true, isActive: true } } },
        },
      },
    });

    const suggestions = balances
      .filter((b) => {
        if (!b.variant.isActive || !b.variant.product.isActive) return false;
        const reorder = parseQuantityScaled(b.variant.reorderLevel.toString());
        if (reorder <= 0n) return false;
        return parseQuantityScaled(b.quantityOnHand.toString()) <= reorder;
      })
      .map((b) => {
        const onHand = Number(b.quantityOnHand);
        const reorder = Number(b.variant.reorderLevel);
        const suggestedOrderQty = Math.max(reorder * 2 - onHand, reorder);
        return {
          variantId: b.variant.id,
          sku: b.variant.sku,
          name: b.variant.name,
          department: b.variant.product.department ?? 'General',
          quantityOnHand: onHand,
          reorderLevel: reorder,
          suggestedOrderQty,
          lastCostMinor: Number(b.weightedAvgCostMinor || b.variant.costMinor),
        };
      })
      .sort((a, b) => a.quantityOnHand - b.quantityOnHand);

    return serializeSafeJson(suggestions);
  }

  // --- Manager-Controlled Void for Suspended / Held Transactions ---

  async voidHeldSaleWithManagerApproval(params: {
    db: TenantPrismaClient;
    saleId: string;
    managerEmail: string;
    passwordOrPin: string;
    reason: string;
    actorUserId: string;
  }) {
    const sale = await params.db.sale.findUnique({ where: { id: params.saleId } });
    if (!sale || sale.status !== 'HELD') {
      throw new BadRequestException({
        code: 'ONLY_HELD_SALES_VOIDABLE',
        message: 'Only suspended/HELD bills may be voided; completed invoices require a linked Return/Credit Note',
      });
    }
    const manager = await verifyApprover({
      db: params.db,
      crypto: this.crypto,
      branchId: sale.branchId,
      managerEmail: params.managerEmail,
      passwordOrPin: params.passwordOrPin,
      anyOfPermissions: [PERMISSIONS.POS_VOID_HELD],
    });

    // The status condition stops a void from overwriting a bill resumed at another lane
    const { count } = await params.db.sale.updateMany({
      where: { id: sale.id, status: 'HELD' },
      data: { status: 'VOIDED', notes: `VOIDED (${manager.email}): ${params.reason}` },
    });
    if (count === 0) {
      throw new ConflictException({
        code: 'HELD_SALE_UNAVAILABLE',
        message: 'This held bill was already resumed or voided',
      });
    }
    const voided = await params.db.sale.findUniqueOrThrow({ where: { id: sale.id } });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'SUPERMARKET.HELD_SALE_VOIDED',
        entityType: 'Sale',
        entityId: sale.id,
        metadata: { approvedById: manager.id, reason: params.reason },
      },
    });
    return serializeSafeJson(voided);
  }

  // --- Department Profitability, Hourly Sales & Cashier Performance Reports ---

  async getOperationalReports(db: TenantPrismaClient, branchId: string, days = 30) {
    const since = new Date(Date.now() - days * 86_400_000);
    const sales = await db.sale.findMany({
      where: {
        branchId,
        status: { in: ['COMPLETED', 'PARTIALLY_RETURNED'] },
        completedAt: { gte: since },
      },
      include: {
        cashier: { select: { id: true, fullName: true } },
        lines: {
          include: {
            variant: {
              select: { product: { select: { department: true, category: { select: { name: true } } } } },
            },
          },
        },
      },
    });

    const deptMap = new Map<string, { revenueMinor: bigint; cogsMinor: bigint; qty: number }>();
    const hourlyMap = new Map<number, { hourColombo: number; invoiceCount: number; revenueMinor: bigint }>();
    const cashierMap = new Map<
      string,
      { cashierId: string; fullName: string; invoiceCount: number; itemsScanned: number; revenueMinor: bigint }
    >();

    for (const s of sales) {
      // Colombo UTC+05:30 hour bucket
      const dt = s.completedAt ?? s.createdAt;
      const colomboHour = Math.floor(((dt.getUTCHours() * 60 + dt.getUTCMinutes() + 330) % 1440) / 60);
      const hEntry = hourlyMap.get(colomboHour) ?? {
        hourColombo: colomboHour,
        invoiceCount: 0,
        revenueMinor: 0n,
      };
      hEntry.invoiceCount++;
      hEntry.revenueMinor += s.grandTotalMinor;
      hourlyMap.set(colomboHour, hEntry);

      const cEntry = cashierMap.get(s.cashierId) ?? {
        cashierId: s.cashierId,
        fullName: s.cashier.fullName,
        invoiceCount: 0,
        itemsScanned: 0,
        revenueMinor: 0n,
      };
      cEntry.invoiceCount++;
      cEntry.revenueMinor += s.grandTotalMinor;

      for (const l of s.lines) {
        const dept = l.variant.product.department ?? l.variant.product.category?.name ?? 'General';
        const dEntry = deptMap.get(dept) ?? { revenueMinor: 0n, cogsMinor: 0n, qty: 0 };
        const qtyNum = Number(l.quantity);
        cEntry.itemsScanned += qtyNum;
        dEntry.qty += qtyNum;
        dEntry.revenueMinor += l.lineTotalMinor;
        dEntry.cogsMinor += multiplyMinorByQuantity(Number(l.unitCostMinor), l.quantity.toString());
        deptMap.set(dept, dEntry);
      }
      cashierMap.set(s.cashierId, cEntry);
    }

    return serializeSafeJson({
      departments: Array.from(deptMap.entries())
        .map(([department, d]) => {
          const grossProfitMinor = d.revenueMinor - d.cogsMinor;
          const marginPercent =
            d.revenueMinor > 0n
              ? Math.round((Number(grossProfitMinor) / Number(d.revenueMinor)) * 1000) / 10
              : 0;
          return {
            department,
            unitsSold: d.qty,
            revenueMinor: d.revenueMinor,
            cogsMinor: d.cogsMinor,
            grossProfitMinor,
            marginPercent,
          };
        })
        .sort((a, b) => Number(b.revenueMinor - a.revenueMinor)),
      hourlySales: Array.from(hourlyMap.values()).sort((a, b) => a.hourColombo - b.hourColombo),
      cashierPerformance: Array.from(cashierMap.values())
        .map((c) => ({
          ...c,
          averageBasketMinor: c.invoiceCount > 0 ? c.revenueMinor / BigInt(c.invoiceCount) : 0n,
        }))
        .sort((a, b) => Number(b.revenueMinor - a.revenueMinor)),
    });
  }
}
