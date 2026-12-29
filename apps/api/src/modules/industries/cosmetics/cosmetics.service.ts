import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { formatQuantityScaled, parseQuantityScaled } from '@nexora/money';
import type {
  ConsumeTesterStockInput,
  TransferToTesterStockInput,
  UpsertCosmeticsSpecInput,
  UpsertCustomerBeautyProfileInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../../common/filters/global-exception.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { InventoryService } from '../../inventory/inventory.service';

/**
 * Product 14 — Cosmetics POS Service.
 * Reuses Fashion variant matrices, Supermarket FEFO expiry batches, and Retail promotions/loyalty.
 * Strictly segregates non-sellable TESTER and SAMPLE inventory from sellable `InventoryBalance`.
 */
@Injectable()
export class CosmeticsService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
  ) {}

  async upsertCosmeticsSpec(params: {
    db: TenantPrismaClient;
    input: UpsertCosmeticsSpecInput;
    actorUserId: string;
  }) {
    const product = await params.db.product.findUnique({ where: { id: params.input.productId } });
    if (!product) {
      throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Cosmetics product not found' });
    }
    const spec = await params.db.cosmeticsSpec.upsert({
      where: { productId: product.id },
      create: {
        productId: product.id,
        shadeName: params.input.shadeName,
        shadeHex: params.input.shadeHex,
        fragranceFamily: params.input.fragranceFamily,
        skinType: params.input.skinType,
        paoMonths: params.input.paoMonths,
        packSizeLabel: params.input.packSizeLabel,
      },
      update: {
        shadeName: params.input.shadeName,
        shadeHex: params.input.shadeHex,
        fragranceFamily: params.input.fragranceFamily,
        skinType: params.input.skinType,
        paoMonths: params.input.paoMonths,
        packSizeLabel: params.input.packSizeLabel,
      },
      include: { product: { include: { brand: true, variants: { include: { balances: true } } } } },
    });

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'COSMETICS.SPEC_UPSERTED',
        entityType: 'CosmeticsSpec',
        entityId: spec.id,
        metadata: { shadeName: spec.shadeName, paoMonths: spec.paoMonths, skinType: spec.skinType },
      },
    });
    return spec;
  }

  async listCatalogue(db: TenantPrismaClient, filters: { query?: string; skinType?: string }) {
    const q = filters.query?.trim();
    const [specs, testers] = await Promise.all([
      db.cosmeticsSpec.findMany({
        where: {
          skinType: filters.skinType?.trim()
            ? { contains: filters.skinType.trim(), mode: 'insensitive' }
            : undefined,
          ...(q
            ? {
                OR: [
                  { shadeName: { contains: q, mode: 'insensitive' } },
                  { fragranceFamily: { contains: q, mode: 'insensitive' } },
                  { product: { name: { contains: q, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
        include: {
          product: {
            include: {
              brand: true,
              category: true,
              variants: { include: { balances: true, batches: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      db.cosmeticsTesterStock.findMany(),
    ]);

    const testerByVariant = new Map<string, { testerQty: number; sampleQty: number }>();
    for (const t of testers) {
      const curr = testerByVariant.get(t.variantId) ?? { testerQty: 0, sampleQty: 0 };
      const qNum = Number(t.quantityOnHand.toString());
      if (t.stockKind === 'TESTER') curr.testerQty += qNum;
      else curr.sampleQty += qNum;
      testerByVariant.set(t.variantId, curr);
    }

    return specs.map((s) => ({
      ...s,
      testerSummary: s.product.variants.map((v) => ({
        variantId: v.id,
        sku: v.sku,
        sellableQty: v.balances.reduce((acc, b) => acc + Number(b.quantityOnHand.toString()), 0),
        nonSellableTesterQty: testerByVariant.get(v.id)?.testerQty ?? 0,
        nonSellableSampleQty: testerByVariant.get(v.id)?.sampleQty ?? 0,
      })),
    }));
  }

  /**
   * Moves units OUT of sellable `InventoryBalance` into strictly non-sellable `CosmeticsTesterStock`.
   * Testers and samples can never be sold through ordinary checkout unless explicitly re-adjusted.
   */
  async transferToTesterStock(params: {
    db: TenantPrismaClient;
    input: TransferToTesterStockInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: 'COSMETICS_TESTER_TRANSFER',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const result = await params.db.$transaction(async (tx) => {
          await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: params.input.variantId,
            quantityDeltaDecimal: `-${params.input.quantityDecimal}`,
            movementType: 'ADJUSTMENT',
            allowNegativeStock: false,
            referenceType: 'CosmeticsTesterTransfer',
            referenceId: params.input.stockKind,
            notes: `Moved to non-sellable ${params.input.stockKind} stock${params.input.notes ? `: ${params.input.notes}` : ''}`,
            actorUserId: params.actorUserId,
          });

          const existing = await tx.cosmeticsTesterStock.findUnique({
            where: {
              warehouseId_variantId_stockKind: {
                warehouseId: params.input.warehouseId,
                variantId: params.input.variantId,
                stockKind: params.input.stockKind,
              },
            },
          });

          const deltaScaled = parseQuantityScaled(params.input.quantityDecimal);
          const nextOnHand = formatQuantityScaled(
            (existing ? parseQuantityScaled(existing.quantityOnHand.toString()) : 0n) + deltaScaled,
          );

          const tester = await tx.cosmeticsTesterStock.upsert({
            where: {
              warehouseId_variantId_stockKind: {
                warehouseId: params.input.warehouseId,
                variantId: params.input.variantId,
                stockKind: params.input.stockKind,
              },
            },
            create: {
              warehouseId: params.input.warehouseId,
              variantId: params.input.variantId,
              stockKind: params.input.stockKind,
              quantityOnHand: nextOnHand,
              notes: params.input.notes,
            },
            update: {
              quantityOnHand: nextOnHand,
              notes: params.input.notes ?? existing?.notes,
            },
          });

          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'COSMETICS.TESTER_STOCK_TRANSFERRED',
              entityType: 'CosmeticsTesterStock',
              entityId: tester.id,
              metadata: {
                stockKind: params.input.stockKind,
                quantityDecimal: params.input.quantityDecimal,
              },
            },
          });
          return tester;
        });

        return serializeSafeJson(result);
      },
    });
  }

  async consumeTesterStock(params: {
    db: TenantPrismaClient;
    input: ConsumeTesterStockInput;
    actorUserId: string;
  }) {
    return params.db.$transaction(async (tx) => {
      const existing = await tx.cosmeticsTesterStock.findUnique({
        where: {
          warehouseId_variantId_stockKind: {
            warehouseId: params.input.warehouseId,
            variantId: params.input.variantId,
            stockKind: params.input.stockKind,
          },
        },
      });
      if (!existing) {
        throw new NotFoundException({
          code: 'TESTER_STOCK_NOT_FOUND',
          message: `No ${params.input.stockKind} balance found for this variant in selected warehouse.`,
        });
      }
      const onHand = parseQuantityScaled(existing.quantityOnHand.toString());
      const consume = parseQuantityScaled(params.input.quantityDecimal);
      if (consume > onHand) {
        throw new ConflictException({
          code: 'INSUFFICIENT_TESTER_STOCK',
          message: `Requested consumption (${params.input.quantityDecimal}) exceeds available ${params.input.stockKind} stock (${formatQuantityScaled(onHand)}).`,
        });
      }

      const nextOnHand = formatQuantityScaled(onHand - consume);
      const nextConsumed = formatQuantityScaled(
        parseQuantityScaled(existing.consumedQty.toString()) + consume,
      );

      const updated = await tx.cosmeticsTesterStock.update({
        where: { id: existing.id },
        data: {
          quantityOnHand: nextOnHand,
          consumedQty: nextConsumed,
          notes: params.input.notes ?? existing.notes,
        },
      });

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'COSMETICS.TESTER_STOCK_CONSUMED',
          entityType: 'CosmeticsTesterStock',
          entityId: updated.id,
          metadata: { stockKind: params.input.stockKind, quantityDecimal: params.input.quantityDecimal },
        },
      });
      return updated;
    });
  }

  async listTesterStock(db: TenantPrismaClient, warehouseId?: string) {
    const rows = await db.cosmeticsTesterStock.findMany({
      where: { warehouseId: warehouseId || undefined },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    const variantIds = Array.from(new Set(rows.map((r) => r.variantId)));
    const variants = variantIds.length
      ? await db.productVariant.findMany({
          where: { id: { in: variantIds } },
          include: { product: { include: { cosmeticsSpec: true, brand: true } } },
        })
      : [];
    const varMap = new Map(variants.map((v) => [v.id, v]));

    return rows.map((r) => ({
      ...r,
      variantName: varMap.get(r.variantId)?.name ?? r.variantId,
      sku: varMap.get(r.variantId)?.sku ?? '',
      shadeName: varMap.get(r.variantId)?.product.cosmeticsSpec?.shadeName ?? null,
      brandName: varMap.get(r.variantId)?.product.brand?.name ?? null,
    }));
  }

  async upsertCustomerBeautyProfile(params: {
    db: TenantPrismaClient;
    input: UpsertCustomerBeautyProfileInput;
    actorUserId: string;
  }) {
    const customer = await params.db.customer.findUnique({ where: { id: params.input.customerId } });
    if (!customer) {
      throw new NotFoundException({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found' });
    }
    const profile = await params.db.customerBeautyProfile.upsert({
      where: { customerId: customer.id },
      create: {
        customerId: customer.id,
        skinType: params.input.skinType,
        preferredShades: params.input.preferredShades,
        preferredBrands: params.input.preferredBrands,
        allergiesOrSensitivities: params.input.allergiesOrSensitivities,
        assignedConsultantId: params.input.assignedConsultantId,
      },
      update: {
        skinType: params.input.skinType,
        preferredShades: params.input.preferredShades,
        preferredBrands: params.input.preferredBrands,
        allergiesOrSensitivities: params.input.allergiesOrSensitivities,
        assignedConsultantId: params.input.assignedConsultantId,
      },
    });

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'COSMETICS.BEAUTY_PROFILE_UPDATED',
        entityType: 'CustomerBeautyProfile',
        entityId: profile.id,
        metadata: { customerId: customer.id, consentConfirmed: params.input.consentConfirmed, assignedConsultantId: profile.assignedConsultantId ?? null },
      },
    });
    return profile;
  }

  async listCustomerBeautyProfiles(db: TenantPrismaClient) {
    const profiles = await db.customerBeautyProfile.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    const customerIds = profiles.map((p) => p.customerId);
    const customers = customerIds.length
      ? await db.customer.findMany({ where: { id: { in: customerIds } } })
      : [];
    const custMap = new Map(customers.map((c) => [c.id, c]));
    return profiles.map((p) => ({
      ...p,
      customerName: custMap.get(p.customerId)?.name ?? p.customerId,
      customerPhone: custMap.get(p.customerId)?.phone ?? '',
    }));
  }

  async getReports(db: TenantPrismaClient) {
    const [specs, testers, expiringBatches] = await Promise.all([
      db.cosmeticsSpec.findMany({
        include: {
          product: {
            include: {
              brand: true,
              variants: {
                include: {
                  saleLines: { where: { sale: { status: 'COMPLETED' } } },
                },
              },
            },
          },
        },
      }),
      this.listTesterStock(db),
      db.inventoryBatch.findMany({
        where: {
          expiryDate: { not: null },
          variant: { product: { cosmeticsSpec: { isNot: null } } },
        },
        include: { variant: { include: { product: { include: { cosmeticsSpec: true } } } } },
        orderBy: { expiryDate: 'asc' },
        take: 50,
      }),
    ]);

    const brandTotals = new Map<string, { revenueMinor: bigint; cogsMinor: bigint; units: number }>();
    const shadeSales: Array<{
      shadeName: string;
      productName: string;
      unitsSold: number;
      revenueMinor: number;
    }> = [];

    for (const s of specs) {
      const brandName = s.product.brand?.name ?? 'Unbranded';
      let rev = 0n;
      let cogs = 0n;
      let units = 0;

      for (const v of s.product.variants) {
        for (const sl of v.saleLines) {
          const qScaled = parseQuantityScaled(sl.quantity.toString());
          units += Number(qScaled) / 10000;
          rev += sl.lineTotalMinor;
          cogs += (sl.unitCostMinor * qScaled) / 10000n;
        }
      }

      const b = brandTotals.get(brandName) ?? { revenueMinor: 0n, cogsMinor: 0n, units: 0 };
      b.revenueMinor += rev;
      b.cogsMinor += cogs;
      b.units += units;
      brandTotals.set(brandName, b);

      shadeSales.push({
        shadeName: s.shadeName ?? 'Standard',
        productName: s.product.name,
        unitsSold: units,
        revenueMinor: Number(rev),
      });
    }

    return {
      brandProfitability: Array.from(brandTotals.entries()).map(([brandName, val]) => ({
        brandName,
        unitsSold: val.units,
        revenueMinor: Number(val.revenueMinor),
        cogsMinor: Number(val.cogsMinor),
        grossProfitMinor: Number(val.revenueMinor - val.cogsMinor),
      })),
      shadeSales,
      testerConsumption: testers.map((t) => ({
        variantName: t.variantName,
        stockKind: t.stockKind,
        quantityOnHand: Number(t.quantityOnHand.toString()),
        consumedQty: Number(t.consumedQty.toString()),
      })),
      batchExpiry: expiringBatches.map((b) => ({
        batchNumber: b.batchNumber,
        variantName: b.variant.name,
        shadeName: b.variant.product.cosmeticsSpec?.shadeName ?? null,
        paoMonths: b.variant.product.cosmeticsSpec?.paoMonths ?? null,
        quantityOnHand: Number(b.quantityOnHand.toString()),
        expiryDate: b.expiryDate,
        isQuarantined: b.isQuarantined,
      })),
    };
  }
}
