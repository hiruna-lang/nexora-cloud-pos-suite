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
} from '@nexora/money';
import type {
  CreateFashionCollectionInput,
  CreateFashionStyleMatrixInput,
  CreateProductReservationInput,
  ProcessVariantExchangeInput,
  RecordSalesCommissionInput,
  SettleProductReservationInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../../common/filters/global-exception.filter';
import { applyScheduledPrices } from '../../../common/pricing/scheduled-price';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { InventoryService } from '../../inventory/inventory.service';

@Injectable()
export class FashionService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
  ) {}

  // --- Seasonal Collections & Markdowns ---

  async listCollections(db: TenantPrismaClient) {
    const items = await db.fashionCollection.findMany({
      include: { _count: { select: { products: true } } },
      orderBy: { launchDate: 'desc' },
    });
    return serializeSafeJson(items);
  }

  async createCollection(params: {
    db: TenantPrismaClient;
    input: CreateFashionCollectionInput;
    actorUserId: string;
  }) {
    const code = params.input.code.toUpperCase();
    const existing = await params.db.fashionCollection.findUnique({ where: { code } });
    if (existing) {
      throw new ConflictException({
        code: 'COLLECTION_CODE_EXISTS',
        message: `Collection code "${code}" already exists`,
      });
    }
    const col = await params.db.fashionCollection.create({
      data: {
        code,
        name: params.input.name,
        season: params.input.season,
        markdownBps: params.input.markdownBps,
        isClearance: params.input.isClearance,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'FASHION.COLLECTION_CREATED',
        entityType: 'FashionCollection',
        entityId: col.id,
        metadata: { code, season: col.season, markdownBps: col.markdownBps },
      },
    });
    return serializeSafeJson(col);
  }

  async updateCollectionMarkdown(params: {
    db: TenantPrismaClient;
    collectionId: string;
    markdownBps: number;
    isClearance: boolean;
    actorUserId: string;
  }) {
    const updated = await params.db.fashionCollection.update({
      where: { id: params.collectionId },
      data: { markdownBps: params.markdownBps, isClearance: params.isClearance },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'FASHION.MARKDOWN_UPDATED',
        entityType: 'FashionCollection',
        entityId: updated.id,
        metadata: { markdownBps: params.markdownBps, isClearance: params.isClearance },
      },
    });
    return serializeSafeJson(updated);
  }

  /**
   * Parent Product + Size x Colour Variant Matrix Creator.
   * Strictly maintains independent variant-level SKUs, unique barcodes, attributes,
   * and variant-level inventory balances (NEVER stores only a parent-level quantity).
   */
  async createStyleMatrix(params: {
    db: TenantPrismaClient;
    input: CreateFashionStyleMatrixInput;
    actorUserId: string;
  }) {
    const created = await params.db.$transaction(async (tx) => {
      let brandId: string | undefined;
      if (params.input.brandName) {
        const brand = await tx.brand.upsert({
          where: { name: params.input.brandName },
          create: { name: params.input.brandName },
          update: {},
        });
        brandId = brand.id;
      }

      const variantDefs: Array<{
        sku: string;
        barcode: string;
        name: string;
        attributes: Record<string, string>;
      }> = [];

      const prefix = params.input.skuPrefix.toUpperCase();
      const barcodeBase = `${Date.now().toString().slice(-7)}`;
      let seq = 1;

      for (const size of params.input.sizes) {
        for (const colour of params.input.colours) {
          const sSlug = size.toUpperCase().replace(/[^A-Z0-9]/g, '');
          const cSlug = colour.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
          const sku = `${prefix}-${cSlug}-${sSlug}`;
          const barcode = `20${barcodeBase}${String(seq++).padStart(3, '0')}`;
          const attributes: Record<string, string> = { size, colour };
          if (params.input.style) attributes['style'] = params.input.style;
          if (params.input.material) attributes['material'] = params.input.material;
          variantDefs.push({
            sku,
            barcode,
            name: `${params.input.styleName} (${colour} / ${size})`,
            attributes,
          });
        }
      }

      const product = await tx.product.create({
        data: {
          name: params.input.styleName,
          brandId,
          collectionId: params.input.collectionId,
          categoryId: params.input.categoryId,
          unitOfMeasureId: params.input.unitOfMeasureId,
          itemType: 'STOCK',
          variants: {
            create: variantDefs.map((vd) => ({
              sku: vd.sku,
              name: vd.name,
              costMinor: BigInt(params.input.costMinor),
              sellingPriceMinor: BigInt(params.input.sellingPriceMinor),
              attributes: vd.attributes,
              barcodes: { create: [{ barcode: vd.barcode }] },
            })),
          },
        },
        include: { variants: { include: { barcodes: true } }, brand: true, collection: true },
      });

      const openingNum = Number(params.input.openingQtyPerVariant);
      for (const variant of product.variants) {
        if (openingNum > 0) {
          await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: variant.id,
            quantityDeltaDecimal: params.input.openingQtyPerVariant,
            movementType: 'OPENING',
            unitCostMinor: params.input.costMinor,
            allowNegativeStock: false,
            referenceType: 'FASHION_MATRIX',
            referenceId: product.id,
            notes: `Matrix opening stock for ${variant.sku}`,
            actorUserId: params.actorUserId,
          });
        } else {
          await tx.inventoryBalance.create({
            data: {
              warehouseId: params.input.warehouseId,
              variantId: variant.id,
              quantityOnHand: '0',
              weightedAvgCostMinor: BigInt(params.input.costMinor),
            },
          });
        }
      }

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'FASHION.MATRIX_CREATED',
          entityType: 'Product',
          entityId: product.id,
          metadata: { styleName: product.name, variantCount: product.variants.length },
        },
      });

      return product;
    });

    return serializeSafeJson(created);
  }

  /** Branch-level variant availability matrix (Size x Colour balances per warehouse). */
  async getVariantAvailabilityMatrix(db: TenantPrismaClient, warehouseId?: string) {
    const products = await db.product.findMany({
      where: {
        isActive: true,
        variants: { some: { isActive: true } },
      },
      include: {
        brand: { select: { name: true } },
        collection: { select: { code: true, name: true, season: true, markdownBps: true } },
        variants: {
          where: { isActive: true },
          include: {
            barcodes: { take: 1 },
            balances: {
              where: warehouseId ? { warehouseId } : undefined,
              include: { warehouse: { select: { id: true, code: true, name: true } } },
            },
          },
          orderBy: { sku: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(products);
  }

  /**
   * Clothing / Footwear Size & Colour Variant Exchange with exact price-difference settlement.
   * Atomically restocks returned variant, deducts replacement variant under `SELECT FOR UPDATE`,
   * prevents double-exchanging the same invoice line, and handles positive top-up or negative store credit.
   */
  async processVariantExchange(params: {
    db: TenantPrismaClient;
    input: ProcessVariantExchangeInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: 'FASHION_VARIANT_EXCHANGE',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const exchange = await params.db.$transaction(async (tx) => {
          const sale = await tx.sale.findUnique({
            where: { id: params.input.originalSaleId },
            include: { lines: true },
          });
          if (!sale || sale.status === 'HELD') {
            throw new NotFoundException({
              code: 'SALE_NOT_FOUND',
              message: 'Completed original sale not found',
            });
          }
          const origLine = sale.lines.find((l) => l.id === params.input.returnedSaleLineId);
          if (!origLine) {
            throw new NotFoundException({
              code: 'SALE_LINE_NOT_FOUND',
              message: 'Original invoice line not found',
            });
          }
          const soldScaled = parseQuantityScaled(origLine.quantity.toString());
          const returnedScaled = parseQuantityScaled(origLine.returnedQuantity.toString());
          const exchScaled = parseQuantityScaled(params.input.quantityDecimal);
          if (returnedScaled + exchScaled > soldScaled) {
            throw new BadRequestException({
              code: 'EXCHANGE_QTY_EXCEEDS_SOLD',
              message: 'Exchange quantity exceeds remaining exchangeable quantity on this invoice line',
            });
          }

          const [replacement] = await applyScheduledPrices(
            tx,
            { warehouseId: params.input.warehouseId },
            await tx.productVariant.findMany({
              where: { id: params.input.replacementVariantId },
            }),
          );
          if (!replacement || !replacement.isActive) {
            throw new NotFoundException({
              code: 'REPLACEMENT_VARIANT_NOT_FOUND',
              message: 'Replacement size/colour variant not found',
            });
          }

          const origValBig = multiplyMinorByQuantity(
            Number(origLine.unitPriceMinor),
            params.input.quantityDecimal,
          );
          const replValBig = multiplyMinorByQuantity(
            Number(replacement.sellingPriceMinor),
            params.input.quantityDecimal,
          );
          const priceDiffBig = replValBig - origValBig;

          // 1. Restock returned size/colour variant
          await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: origLine.variantId,
            quantityDeltaDecimal: params.input.quantityDecimal,
            movementType: 'SALE_RETURN',
            unitCostMinor: Number(origLine.unitCostMinor),
            allowNegativeStock: false,
            referenceType: 'VariantExchange',
            referenceId: sale.id,
            notes: `Exchanged out: ${params.input.reason}`,
            actorUserId: params.actorUserId,
          });

          // 2. Deduct replacement size/colour variant (enforces stock lock & non-negative balance)
          await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: replacement.id,
            quantityDeltaDecimal: `-${params.input.quantityDecimal}`,
            movementType: 'SALE',
            allowNegativeStock: false,
            referenceType: 'VariantExchange',
            referenceId: sale.id,
            notes: `Exchange replacement issued for ${sale.saleNumber}`,
            actorUserId: params.actorUserId,
          });

          // 3. Mark original line returnedQuantity so the same item cannot be exchanged/refunded twice
          await tx.saleLine.update({
            where: { id: origLine.id },
            data: { returnedQuantity: formatQuantityScaled(returnedScaled + exchScaled) },
          });

          // 4. If replacement is cheaper & settled via STORE_CREDIT, credit customer storeCreditMinor
          if (priceDiffBig < 0n && params.input.settlementMethod === 'STORE_CREDIT' && sale.customerId) {
            await tx.customer.update({
              where: { id: sale.customerId },
              data: { storeCreditMinor: { increment: -priceDiffBig } },
            });
          }

          const exchangeNumber = `EXCH-${Date.now().toString().slice(-7)}-${Math.floor(Math.random() * 90 + 10)}`;
          const record = await tx.variantExchange.create({
            data: {
              exchangeNumber,
              idempotencyKey: params.input.idempotencyKey,
              originalSaleId: sale.id,
              returnedSaleLineId: origLine.id,
              returnedVariantId: origLine.variantId,
              replacementVariantId: replacement.id,
              warehouseId: params.input.warehouseId,
              quantity: params.input.quantityDecimal,
              priceDiffMinor: priceDiffBig,
              settlementMethod: params.input.settlementMethod,
              processedById: params.actorUserId,
              reason: params.input.reason,
            },
          });

          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'FASHION.VARIANT_EXCHANGED',
              entityType: 'VariantExchange',
              entityId: record.id,
              metadata: {
                exchangeNumber,
                returnedVariantId: origLine.variantId,
                replacementVariantId: replacement.id,
                priceDiffMinor: Number(priceDiffBig),
              },
            },
          });

          return record;
        });

        return serializeSafeJson(exchange);
      },
    });
  }

  // --- Product Reservations / Layaway ---

  async listProductReservations(db: TenantPrismaClient, branchIds: string[]) {
    const items = await db.productReservation.findMany({
      where: { branchId: { in: branchIds } },
      include: { customer: { select: { name: true, phone: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(items);
  }

  async createProductReservation(params: {
    db: TenantPrismaClient;
    input: CreateProductReservationInput;
    actorUserId: string;
  }) {
    const created = await params.db.$transaction(async (tx) => {
      const [variant] = await applyScheduledPrices(
        tx,
        { branchId: params.input.branchId },
        await tx.productVariant.findMany({ where: { id: params.input.variantId } }),
      );
      if (!variant) {
        throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Variant not found' });
      }
      const locked = await tx.$queryRaw<
        Array<{ id: string; quantityOnHand: string; quantityReserved: string }>
      >`SELECT id, "quantityOnHand"::text AS "quantityOnHand", "quantityReserved"::text AS "quantityReserved"
         FROM inventory_balances
         WHERE "warehouseId" = ${params.input.warehouseId} AND "variantId" = ${params.input.variantId}
         FOR UPDATE`;

      const bal = locked[0];
      const onHand = parseQuantityScaled(bal?.quantityOnHand ?? '0');
      const reserved = parseQuantityScaled(bal?.quantityReserved ?? '0');
      const reqQty = parseQuantityScaled(params.input.quantityDecimal);

      if (!bal || onHand - reserved < reqQty) {
        throw new ConflictException({
          code: 'INSUFFICIENT_AVAILABLE_STOCK',
          message: 'Insufficient unreserved stock available to place reservation/layaway',
        });
      }

      await tx.inventoryBalance.update({
        where: { id: bal.id },
        data: { quantityReserved: formatQuantityScaled(reserved + reqQty) },
      });

      const totalMinor = multiplyMinorByQuantity(
        Number(variant.sellingPriceMinor),
        params.input.quantityDecimal,
      );
      const reservationNumber = `LAY-${Date.now().toString().slice(-7)}`;
      const expiresAt = new Date(Date.now() + params.input.holdDays * 24 * 60 * 60 * 1000);

      const resv = await tx.productReservation.create({
        data: {
          reservationNumber,
          branchId: params.input.branchId,
          warehouseId: params.input.warehouseId,
          variantId: params.input.variantId,
          customerId: params.input.customerId,
          quantity: params.input.quantityDecimal,
          depositMinor: BigInt(params.input.depositMinor),
          totalMinor,
          expiresAt,
          createdById: params.actorUserId,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'FASHION.RESERVATION_CREATED',
          entityType: 'ProductReservation',
          entityId: resv.id,
          metadata: { reservationNumber, quantity: params.input.quantityDecimal },
        },
      });
      return resv;
    });
    return serializeSafeJson(created);
  }

  async updateReservationStatus(params: {
    db: TenantPrismaClient;
    reservationId: string;
    status: 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
    actorUserId: string;
  }) {
    const updated = await params.db.$transaction(async (tx) => {
      const resv = await tx.productReservation.findUnique({ where: { id: params.reservationId } });
      if (!resv || resv.status !== 'RESERVED') {
        throw new BadRequestException({
          code: 'RESERVATION_NOT_ACTIVE',
          message: 'Only active RESERVED holds can be updated',
        });
      }
      const bal = await tx.inventoryBalance.findUnique({
        where: {
          warehouseId_variantId: { warehouseId: resv.warehouseId, variantId: resv.variantId },
        },
      });
      if (bal) {
        const nextReserved =
          parseQuantityScaled(bal.quantityReserved.toString()) -
          parseQuantityScaled(resv.quantity.toString());
        await tx.inventoryBalance.update({
          where: { id: bal.id },
          data: { quantityReserved: formatQuantityScaled(nextReserved < 0n ? 0n : nextReserved) },
        });
      }
      return tx.productReservation.update({
        where: { id: resv.id },
        data: { status: params.status },
      });
    });
    return serializeSafeJson(updated);
  }

  /**
   * Settles a Layaway / Product Reservation atomically:
   * validates remaining balance (totalMinor - depositMinor), releases quantityReserved,
   * deducts quantityOnHand under row lock, marks reservation COMPLETED, and audits.
   */
  async settleProductReservation(params: {
    db: TenantPrismaClient;
    reservationId: string;
    input: SettleProductReservationInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: `FASHION_LAYAWAY_SETTLE:${params.reservationId}`,
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const settled = await params.db.$transaction(async (tx) => {
          const resv = await tx.productReservation.findUnique({
            where: { id: params.reservationId },
          });
          if (!resv || resv.status !== 'RESERVED') {
            throw new BadRequestException({
              code: 'RESERVATION_NOT_SETTLABLE',
              message: 'Only active RESERVED layaway holds can be settled',
            });
          }
          const balanceDue = resv.totalMinor - resv.depositMinor;
          if (BigInt(params.input.balancePaidMinor) < balanceDue) {
            throw new BadRequestException({
              code: 'INSUFFICIENT_LAYAWAY_SETTLEMENT',
              message: `Balance payment is below required remaining layaway balance (${balanceDue})`,
            });
          }

          // Release reserved quantity & deduct physical stock atomically
          const bal = await tx.inventoryBalance.findUnique({
            where: {
              warehouseId_variantId: { warehouseId: resv.warehouseId, variantId: resv.variantId },
            },
          });
          if (bal) {
            const nextReserved =
              parseQuantityScaled(bal.quantityReserved.toString()) -
              parseQuantityScaled(resv.quantity.toString());
            await tx.inventoryBalance.update({
              where: { id: bal.id },
              data: { quantityReserved: formatQuantityScaled(nextReserved < 0n ? 0n : nextReserved) },
            });
          }

          await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: resv.warehouseId,
            variantId: resv.variantId,
            quantityDeltaDecimal: `-${resv.quantity.toString()}`,
            movementType: 'SALE',
            allowNegativeStock: false,
            referenceType: 'ProductReservation',
            referenceId: resv.id,
            notes: `Layaway settled ${resv.reservationNumber}`,
            actorUserId: params.actorUserId,
          });

          const next = await tx.productReservation.update({
            where: { id: resv.id },
            data: { status: 'COMPLETED' },
          });
          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'FASHION.LAYAWAY_SETTLED',
              entityType: 'ProductReservation',
              entityId: resv.id,
              metadata: {
                reservationNumber: resv.reservationNumber,
                depositMinor: Number(resv.depositMinor),
                balancePaidMinor: params.input.balancePaidMinor,
                method: params.input.paymentMethod,
              },
            },
          });
          return next;
        });
        return serializeSafeJson(settled);
      },
    });
  }

  // --- Sales Commissions & Refund Reversals ---

  async listCommissions(db: TenantPrismaClient) {
    const items = await db.salesCommission.findMany({
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async recordSalesCommission(params: {
    db: TenantPrismaClient;
    input: RecordSalesCommissionInput;
    actorUserId: string;
  }) {
    const sale = await params.db.sale.findUnique({ where: { id: params.input.saleId } });
    if (!sale || sale.status === 'HELD') {
      throw new NotFoundException({ code: 'SALE_NOT_FOUND', message: 'Completed sale not found' });
    }
    const commMinor = (sale.netSubtotalMinor * BigInt(params.input.rateBps) + 5000n) / 10000n;
    const comm = await params.db.salesCommission.create({
      data: {
        saleId: sale.id,
        staffUserId: params.input.staffUserId,
        rateBps: params.input.rateBps,
        commissionMinor: commMinor,
        status: 'EARNED',
      },
    });
    return serializeSafeJson(comm);
  }

  async reverseCommission(db: TenantPrismaClient, commissionId: string, saleReturnId?: string) {
    const orig = await db.salesCommission.findUnique({ where: { id: commissionId } });
    if (!orig || orig.status === 'REVERSED') {
      throw new BadRequestException({
        code: 'COMMISSION_NOT_REVERSIBLE',
        message: 'Commission already reversed or missing',
      });
    }
    const reversal = await db.$transaction(async (tx) => {
      await tx.salesCommission.update({ where: { id: orig.id }, data: { status: 'REVERSED' } });
      return tx.salesCommission.create({
        data: {
          saleId: orig.saleId,
          saleReturnId,
          staffUserId: orig.staffUserId,
          rateBps: orig.rateBps,
          commissionMinor: -orig.commissionMinor,
          status: 'REVERSED',
        },
      });
    });
    return serializeSafeJson(reversal);
  }

  // --- Fashion Sell-Through, Collection Stock Ageing & Best-Selling Sizes/Colours ---

  async getFashionAnalyticsReport(db: TenantPrismaClient, warehouseId?: string) {
    const [collections, variants, saleLines] = await Promise.all([
      db.fashionCollection.findMany({ orderBy: { launchDate: 'desc' } }),
      db.productVariant.findMany({
        where: { isActive: true },
        include: {
          product: { select: { collectionId: true } },
          balances: { where: warehouseId ? { warehouseId } : undefined },
        },
      }),
      db.saleLine.findMany({
        where: { sale: { status: { in: ['COMPLETED', 'PARTIALLY_RETURNED'] } } },
        select: { variantId: true, quantity: true, returnedQuantity: true, lineTotalMinor: true },
      }),
    ]);

    const soldByVariant = new Map<string, { netQty: number; revMinor: number }>();
    for (const sl of saleLines) {
      const net = Math.max(0, Number(sl.quantity) - Number(sl.returnedQuantity));
      const cur = soldByVariant.get(sl.variantId) ?? { netQty: 0, revMinor: 0 };
      cur.netQty += net;
      cur.revMinor += Number(sl.lineTotalMinor);
      soldByVariant.set(sl.variantId, cur);
    }

    const sizeStats = new Map<string, { qtySold: number; revenueMinor: number }>();
    const colourStats = new Map<string, { qtySold: number; revenueMinor: number }>();
    const collectionStats = new Map<
      string,
      { soldUnits: number; remainingUnits: number; revenueMinor: number }
    >();

    for (const v of variants) {
      const sold = soldByVariant.get(v.id) ?? { netQty: 0, revMinor: 0 };
      const onHand = v.balances.reduce((s, b) => s + Number(b.quantityOnHand), 0);
      const attrs = (v.attributes ?? {}) as Record<string, string>;

      if (attrs['size']) {
        const s = sizeStats.get(attrs['size']) ?? { qtySold: 0, revenueMinor: 0 };
        s.qtySold += sold.netQty;
        s.revenueMinor += sold.revMinor;
        sizeStats.set(attrs['size'], s);
      }
      if (attrs['colour']) {
        const c = colourStats.get(attrs['colour']) ?? { qtySold: 0, revenueMinor: 0 };
        c.qtySold += sold.netQty;
        c.revenueMinor += sold.revMinor;
        colourStats.set(attrs['colour'], c);
      }
      if (v.product.collectionId) {
        const cs = collectionStats.get(v.product.collectionId) ?? {
          soldUnits: 0,
          remainingUnits: 0,
          revenueMinor: 0,
        };
        cs.soldUnits += sold.netQty;
        cs.remainingUnits += onHand;
        cs.revenueMinor += sold.revMinor;
        collectionStats.set(v.product.collectionId, cs);
      }
    }

    const nowMs = Date.now();
    return {
      collections: collections.map((col) => {
        const st = collectionStats.get(col.id) ?? {
          soldUnits: 0,
          remainingUnits: 0,
          revenueMinor: 0,
        };
        const totalUnits = st.soldUnits + st.remainingUnits;
        const sellThroughPercent =
          totalUnits > 0 ? Math.round((st.soldUnits / totalUnits) * 1000) / 10 : 0;
        const ageDays = Math.max(0, Math.floor((nowMs - col.launchDate.getTime()) / 86_400_000));
        return {
          id: col.id,
          code: col.code,
          name: col.name,
          season: col.season,
          markdownBps: col.markdownBps,
          ageDays,
          soldUnits: st.soldUnits,
          remainingUnits: st.remainingUnits,
          sellThroughPercent,
          revenueMinor: st.revenueMinor,
        };
      }),
      bestSellingSizes: Array.from(sizeStats.entries())
        .map(([size, st]) => ({ size, ...st }))
        .sort((a, b) => b.qtySold - a.qtySold),
      bestSellingColours: Array.from(colourStats.entries())
        .map(([colour, st]) => ({ colour, ...st }))
        .sort((a, b) => b.qtySold - a.qtySold),
    };
  }
}
