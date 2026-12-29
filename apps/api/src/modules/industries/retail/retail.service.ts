import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import {
  multiplyMinorByQuantity,
  parseMajorToMinor,
  parseQuantityScaled,
  QUANTITY_SCALE,
} from '@nexora/money';
import { renderBarcodeLabelsHtml } from '@nexora/printing';
import { toCsv } from '@nexora/utilities';
import type {
  AdjustLoyaltyPointsInput,
  BarcodeLabelRequestInput,
  CommitProductImportInput,
  CreatePromotionInput,
  EvaluatePromotionsInput,
  IssueGiftVoucherInput,
  PreviewProductImportInput,
  RedeemGiftVoucherInput,
  SetCustomerPriceInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../../common/filters/global-exception.filter';
import { applyScheduledPrices } from '../../../common/pricing/scheduled-price';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { InventoryService } from '../../inventory/inventory.service';
import { parseXlsxBase64Rows } from './xlsx-parser';

/** Lightweight RFC-4180 CSV parser supporting quoted commas & UTF-8 Sinhala/Tamil headers. */
function parseCsvRows(raw: string): { headers: string[]; rows: Array<Record<string, string>> } {
  const clean = raw.replace(/^\uFEFF/, '').trim();
  const lines: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      // skip CR
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) lines.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) lines.push(row);

  if (lines.length < 2) {
    throw new BadRequestException({
      code: 'CSV_EMPTY',
      message: 'CSV must contain a header row and at least one product data row',
    });
  }
  const headers = lines[0]!;
  const rows = lines.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
  return { headers, rows };
}

@Injectable()
export class RetailService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
  ) {}

  // --- Bulk CSV / Spreadsheet Product Importer (Reusable Across Retail/Fashion/Supermarket/Bookshop) ---

  async previewProductImport(db: TenantPrismaClient, input: PreviewProductImportInput) {
    const { headers, rows } = input.xlsxBase64
      ? parseXlsxBase64Rows(input.xlsxBase64)
      : parseCsvRows(input.csvContent ?? '');
    const m = input.mapping;

    const skusInFile: string[] = [];
    const barcodesInFile: string[] = [];
    for (const r of rows) {
      const sku = (r[m.skuColumn] ?? '').trim().toUpperCase();
      if (sku) skusInFile.push(sku);
      const bc = m.barcodeColumn ? (r[m.barcodeColumn] ?? '').trim() : '';
      if (bc) barcodesInFile.push(bc);
    }

    const [existingVariants, existingBarcodes] = await Promise.all([
      skusInFile.length > 0
        ? db.productVariant.findMany({
            where: { sku: { in: skusInFile } },
            select: { sku: true },
          })
        : [],
      barcodesInFile.length > 0
        ? db.productBarcode.findMany({
            where: { barcode: { in: barcodesInFile } },
            select: { barcode: true },
          })
        : [],
    ]);
    const existingSkuSet = new Set(existingVariants.map((v) => v.sku.toUpperCase()));
    const existingBcSet = new Set(existingBarcodes.map((b) => b.barcode));
    const seenFileSkus = new Set<string>();
    const seenFileBarcodes = new Set<string>();

    const previewRows: Array<{
      rowNumber: number;
      name: string;
      sku: string;
      barcode?: string;
      costMinor: number;
      sellingPriceMinor: number;
      wholesalePriceMinor?: number;
      openingStockDecimal?: string;
      attributes: Record<string, string>;
      errors: string[];
    }> = [];

    rows.forEach((r, idx) => {
      const rowNumber = idx + 2;
      const errors: string[] = [];
      const name = (r[m.nameColumn] ?? '').trim();
      const sku = (r[m.skuColumn] ?? '').trim().toUpperCase();
      const barcode = m.barcodeColumn ? (r[m.barcodeColumn] ?? '').trim() || undefined : undefined;
      const costRaw = (r[m.costColumn] ?? '').trim();
      const sellRaw = (r[m.sellingPriceColumn] ?? '').trim();
      const wholesaleRaw = m.wholesalePriceColumn ? (r[m.wholesalePriceColumn] ?? '').trim() : '';
      const openingRaw = m.openingStockColumn ? (r[m.openingStockColumn] ?? '').trim() : '';

      if (!name) errors.push('Missing product name');
      if (!sku) errors.push('Missing SKU');
      if (sku && existingSkuSet.has(sku)) errors.push(`SKU "${sku}" already exists in database`);
      if (sku && seenFileSkus.has(sku)) errors.push(`Duplicate SKU "${sku}" inside CSV file`);
      if (sku) seenFileSkus.add(sku);

      if (barcode && existingBcSet.has(barcode)) {
        errors.push(`Barcode "${barcode}" already exists in database`);
      }
      if (barcode && seenFileBarcodes.has(barcode)) {
        errors.push(`Duplicate barcode "${barcode}" inside CSV file`);
      }
      if (barcode) seenFileBarcodes.add(barcode);

      let costMinor = 0;
      let sellingPriceMinor = 0;
      let wholesalePriceMinor: number | undefined;
      try {
        costMinor = parseMajorToMinor(costRaw || '0');
      } catch {
        errors.push(`Invalid cost "${costRaw}"`);
      }
      try {
        sellingPriceMinor = parseMajorToMinor(sellRaw);
      } catch {
        errors.push(`Invalid selling price "${sellRaw}"`);
      }
      if (wholesaleRaw) {
        try {
          wholesalePriceMinor = parseMajorToMinor(wholesaleRaw);
        } catch {
          errors.push(`Invalid wholesale price "${wholesaleRaw}"`);
        }
      }
      if (openingRaw && !/^\d+(?:\.\d{1,4})?$/.test(openingRaw)) {
        errors.push(`Invalid opening stock "${openingRaw}"`);
      }

      const attributes: Record<string, string> = {};
      if (m.sizeColumn && r[m.sizeColumn]?.trim()) attributes['size'] = r[m.sizeColumn]!.trim();
      if (m.colourColumn && r[m.colourColumn]?.trim()) {
        attributes['colour'] = r[m.colourColumn]!.trim();
      }

      previewRows.push({
        rowNumber,
        name,
        sku,
        barcode,
        costMinor,
        sellingPriceMinor,
        wholesalePriceMinor,
        openingStockDecimal: openingRaw || undefined,
        attributes,
        errors,
      });
    });

    const invalidRows = previewRows.filter((r) => r.errors.length > 0);
    const errorReportCsv =
      invalidRows.length > 0
        ? toCsv(
            ['Row', 'SKU', 'Name', 'Errors'],
            invalidRows.map((r) => [r.rowNumber, r.sku, r.name, r.errors.join('; ')]),
          )
        : null;

    return {
      headers,
      totalRows: previewRows.length,
      validCount: previewRows.length - invalidRows.length,
      errorCount: invalidRows.length,
      rows: previewRows,
      errorReportCsv,
    };
  }

  async commitProductImport(params: {
    db: TenantPrismaClient;
    input: CommitProductImportInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: 'PRODUCT_BULK_IMPORT',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const preview = await this.previewProductImport(params.db, {
          csvContent: params.input.csvContent,
          xlsxBase64: params.input.xlsxBase64,
          mapping: params.input.mapping,
        });
        const validRows = preview.rows.filter((r) => r.errors.length === 0);
        if (validRows.length === 0) {
          throw new BadRequestException({
            code: 'NO_VALID_IMPORT_ROWS',
            message: 'No valid rows available to import; inspect the error report first',
          });
        }

        const importedCount = await params.db.$transaction(async (tx) => {
          let created = 0;
          for (const row of validRows) {
            const product = await tx.product.create({
              data: {
                name: row.name,
                categoryId: params.input.categoryId,
                unitOfMeasureId: params.input.unitOfMeasureId,
                itemType: 'STOCK',
                variants: {
                  create: {
                    sku: row.sku,
                    name: row.name,
                    costMinor: BigInt(row.costMinor),
                    sellingPriceMinor: BigInt(row.sellingPriceMinor),
                    wholesalePriceMinor:
                      row.wholesalePriceMinor !== undefined
                        ? BigInt(row.wholesalePriceMinor)
                        : null,
                    attributes: row.attributes,
                    barcodes: row.barcode ? { create: [{ barcode: row.barcode }] } : undefined,
                  },
                },
              },
              include: { variants: true },
            });
            const variant = product.variants[0]!;
            if (row.openingStockDecimal && Number(row.openingStockDecimal) > 0) {
              await this.inventoryService.applyStockDeltaTx({
                tx,
                warehouseId: params.input.warehouseId,
                variantId: variant.id,
                quantityDeltaDecimal: row.openingStockDecimal,
                movementType: 'OPENING',
                unitCostMinor: row.costMinor,
                allowNegativeStock: false,
                referenceType: 'BULK_IMPORT',
                notes: 'Opening stock via CSV product import',
                actorUserId: params.actorUserId,
              });
            }
            created++;
          }
          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'CATALOGUE.BULK_IMPORTED',
              entityType: 'Product',
              metadata: {
                importedCount: created,
                skippedErrors: preview.errorCount,
              },
            },
          });
          return created;
        });

        return {
          importedCount,
          skippedErrorCount: preview.errorCount,
          errorReportCsv: preview.errorReportCsv,
        };
      },
    });
  }

  // --- Barcode Labels ---

  async generateBarcodeLabels(
    db: TenantPrismaClient,
    businessName: string,
    currencyCode: string,
    input: BarcodeLabelRequestInput,
  ) {
    const ids = input.items.map((i) => i.variantId);
    const variants = await db.productVariant.findMany({
      where: { id: { in: ids } },
      include: { barcodes: { take: 1 } },
    });
    const map = new Map(variants.map((v) => [v.id, v]));

    const labelItems = input.items.map((req) => {
      const v = map.get(req.variantId);
      if (!v) {
        throw new NotFoundException({
          code: 'VARIANT_NOT_FOUND',
          message: `Variant ${req.variantId} not found`,
        });
      }
      const attrs = (v.attributes ?? {}) as Record<string, string>;
      const attrLabel = Object.entries(attrs)
        .map(([k, val]) => `${k}: ${val}`)
        .join(' | ');
      return {
        businessName,
        productName: v.name,
        sku: v.sku,
        barcode: v.barcodes[0]?.barcode ?? v.sku,
        priceMinor: Number(v.sellingPriceMinor),
        currencyCode,
        variantAttributes: attrLabel || undefined,
        copies: req.copies,
      };
    });

    return {
      labelCount: labelItems.reduce((s, l) => s + l.copies, 0),
      html: renderBarcodeLabelsHtml(labelItems),
    };
  }

  // --- Reusable Server-Side Promotional Pricing Engine ---

  async listPromotions(db: TenantPrismaClient) {
    const items = await db.promotion.findMany({
      orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }],
    });
    return serializeSafeJson(items);
  }

  async createPromotion(params: {
    db: TenantPrismaClient;
    input: CreatePromotionInput;
    actorUserId: string;
  }) {
    const code = params.input.code.toUpperCase();
    const existing = await params.db.promotion.findUnique({ where: { code } });
    if (existing) {
      throw new ConflictException({
        code: 'PROMO_CODE_EXISTS',
        message: `Promotion code "${code}" already exists`,
      });
    }
    const created = await params.db.promotion.create({
      data: {
        code,
        name: params.input.name,
        type: params.input.type,
        priority: params.input.priority,
        stackable: params.input.stackable,
        couponCode: params.input.couponCode?.toUpperCase(),
        discountMinor:
          params.input.discountMinor !== undefined ? BigInt(params.input.discountMinor) : null,
        discountBps: params.input.discountBps ?? null,
        minQty: params.input.minQtyDecimal ?? null,
        buyQty: params.input.buyQty ?? null,
        getQty: params.input.getQty ?? null,
        targetCategoryId: params.input.targetCategoryId,
        targetVariantId: params.input.targetVariantId,
        startsAt: params.input.startsAt ? new Date(params.input.startsAt) : new Date(),
        endsAt: params.input.endsAt ? new Date(params.input.endsAt) : null,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'PROMOTION.CREATED',
        entityType: 'Promotion',
        entityId: created.id,
        metadata: { code, type: created.type, priority: created.priority },
      },
    });
    return serializeSafeJson(created);
  }

  /**
   * Authoritative Server-Side Promotion & Customer-Specific Pricing Evaluator.
   * Deterministic precedence:
   * 1. Customer-specific variant price (`CustomerPrice`) overrides base selling price if configured.
   * 2. Active time-valid promotions run in ascending `priority` order; stops on first non-stackable match.
   */
  async evaluatePromotions(db: TenantPrismaClient, input: EvaluatePromotionsInput) {
    const now = new Date();
    const variantIds = Array.from(new Set(input.lines.map((l) => l.variantId)));
    const [baseVariants, customerPrices, promotions] = await Promise.all([
      db.productVariant.findMany({
        where: { id: { in: variantIds }, isActive: true },
        include: { product: { include: { collection: true } } },
      }),
      input.customerId
        ? db.customerPrice.findMany({
            where: { customerId: input.customerId, variantId: { in: variantIds } },
          })
        : [],
      db.promotion.findMany({
        where: {
          isActive: true,
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gte: now } }],
        },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    const variants = input.branchId
      ? await applyScheduledPrices(db, { branchId: input.branchId }, baseVariants, now)
      : baseVariants;
    const variantMap = new Map(variants.map((v) => [v.id, v]));
    const custPriceMap = new Map(customerPrices.map((cp) => [cp.variantId, Number(cp.priceMinor)]));
    const couponUpper = input.couponCode?.trim().toUpperCase();

    const evaluatedLines = input.lines.map((line) => {
      const v = variantMap.get(line.variantId);
      if (!v) {
        throw new NotFoundException({
          code: 'VARIANT_NOT_FOUND',
          message: `Variant ${line.variantId} not found`,
        });
      }
      const baseUnitMinor = custPriceMap.get(v.id) ?? Number(v.sellingPriceMinor);
      const lineGrossBig = multiplyMinorByQuantity(baseUnitMinor, line.quantityDecimal);
      const qtyScaled = parseQuantityScaled(line.quantityDecimal);
      let remainingBig = lineGrossBig;
      const appliedPromos: Array<{ code: string; name: string; discountMinor: number }> = [];

      // Apply Fashion Collection Markdown automatically if present
      const colMarkdownBps = v.product.collection?.markdownBps ?? 0;
      if (colMarkdownBps > 0 && remainingBig > 0n) {
        const mdDisc = (remainingBig * BigInt(colMarkdownBps) + 5000n) / 10000n;
        remainingBig -= mdDisc;
        appliedPromos.push({
          code: v.product.collection!.code,
          name: `${v.product.collection!.name} Markdown`,
          discountMinor: Number(mdDisc),
        });
      }

      for (const promo of promotions) {
        if (promo.couponCode && promo.couponCode !== couponUpper) continue;
        if (promo.targetVariantId && promo.targetVariantId !== v.id) continue;
        if (promo.targetCategoryId && promo.targetCategoryId !== v.product.categoryId) continue;

        let discBig = 0n;
        if (promo.type === 'FIXED_AMOUNT' && promo.discountMinor) {
          discBig = promo.discountMinor > remainingBig ? remainingBig : promo.discountMinor;
        } else if (promo.type === 'PERCENTAGE' && promo.discountBps) {
          discBig = (remainingBig * BigInt(promo.discountBps) + 5000n) / 10000n;
        } else if (promo.type === 'QUANTITY_TIER' && promo.minQty) {
          const minScaled = parseQuantityScaled(promo.minQty.toString());
          if (qtyScaled >= minScaled) {
            if (promo.discountBps) {
              discBig = (remainingBig * BigInt(promo.discountBps) + 5000n) / 10000n;
            } else if (promo.discountMinor) {
              discBig = promo.discountMinor > remainingBig ? remainingBig : promo.discountMinor;
            }
          }
        } else if (promo.type === 'BUNDLE' && promo.minQty && promo.discountMinor) {
          const bundleSizeScaled = parseQuantityScaled(promo.minQty.toString());
          if (bundleSizeScaled > 0n && qtyScaled >= bundleSizeScaled) {
            const bundles = qtyScaled / bundleSizeScaled;
            discBig = bundles * promo.discountMinor;
            if (discBig > remainingBig) discBig = remainingBig;
          }
        } else if (promo.type === 'BOGO' && promo.buyQty && promo.getQty) {
          const wholeUnits = Number(qtyScaled / QUANTITY_SCALE);
          const groupSize = promo.buyQty + promo.getQty;
          if (groupSize > 0 && wholeUnits >= groupSize) {
            const freeUnits = Math.floor(wholeUnits / groupSize) * promo.getQty;
            discBig = BigInt(freeUnits) * BigInt(baseUnitMinor);
            if (discBig > remainingBig) discBig = remainingBig;
          }
        }

        if (discBig > 0n) {
          remainingBig -= discBig;
          appliedPromos.push({
            code: promo.code,
            name: promo.name,
            discountMinor: Number(discBig),
          });
          if (!promo.stackable) break;
        }
      }

      const totalDiscountMinor = Number(lineGrossBig - remainingBig);
      return {
        variantId: v.id,
        sku: v.sku,
        name: v.name,
        quantityDecimal: line.quantityDecimal,
        unitPriceMinor: baseUnitMinor,
        customerSpecificPriceApplied: custPriceMap.has(v.id),
        grossMinor: Number(lineGrossBig),
        discountMinor: totalDiscountMinor,
        netMinor: Number(remainingBig),
        appliedPromos,
      };
    });

    return {
      lines: evaluatedLines,
      totalGrossMinor: evaluatedLines.reduce((s, l) => s + l.grossMinor, 0),
      totalDiscountMinor: evaluatedLines.reduce((s, l) => s + l.discountMinor, 0),
      totalNetMinor: evaluatedLines.reduce((s, l) => s + l.netMinor, 0),
    };
  }

  // --- Gift Vouchers ---

  async listGiftVouchers(db: TenantPrismaClient) {
    const items = await db.giftVoucher.findMany({
      include: { customer: { select: { name: true, phone: true } } },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async issueGiftVoucher(params: {
    db: TenantPrismaClient;
    input: IssueGiftVoucherInput;
    actorUserId: string;
  }) {
    const code = `GV-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 9000 + 1000)}`;
    const voucher = await params.db.giftVoucher.create({
      data: {
        code,
        initialMinor: BigInt(params.input.amountMinor),
        balanceMinor: BigInt(params.input.amountMinor),
        customerId: params.input.customerId,
        expiresAt: params.input.expiresAt ? new Date(params.input.expiresAt) : null,
        issuedById: params.actorUserId,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'VOUCHER.ISSUED',
        entityType: 'GiftVoucher',
        entityId: voucher.id,
        metadata: { code, amountMinor: params.input.amountMinor },
      },
    });
    return serializeSafeJson(voucher);
  }

  async redeemGiftVoucher(params: {
    db: TenantPrismaClient;
    input: RedeemGiftVoucherInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: `GIFT_VOUCHER:${params.input.code.toUpperCase()}`,
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const updated = await params.db.$transaction(async (tx) => {
          const voucher = await tx.giftVoucher.findUnique({
            where: { code: params.input.code.toUpperCase() },
          });
          if (!voucher) {
            throw new NotFoundException({ code: 'VOUCHER_NOT_FOUND', message: 'Gift voucher not found' });
          }
          if (voucher.status !== 'ACTIVE') {
            throw new BadRequestException({
              code: 'VOUCHER_NOT_ACTIVE',
              message: `Voucher status is ${voucher.status}`,
            });
          }
          if (voucher.expiresAt && voucher.expiresAt <= new Date()) {
            await tx.giftVoucher.update({ where: { id: voucher.id }, data: { status: 'EXPIRED' } });
            throw new BadRequestException({ code: 'VOUCHER_EXPIRED', message: 'Gift voucher has expired' });
          }
          const redeemBig = BigInt(params.input.amountMinor);
          if (redeemBig > voucher.balanceMinor) {
            throw new BadRequestException({
              code: 'VOUCHER_INSUFFICIENT_BALANCE',
              message: 'Redemption amount exceeds remaining voucher balance',
            });
          }
          const nextBal = voucher.balanceMinor - redeemBig;
          const next = await tx.giftVoucher.update({
            where: { id: voucher.id },
            data: { balanceMinor: nextBal, status: nextBal === 0n ? 'REDEEMED' : 'ACTIVE' },
          });
          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'VOUCHER.REDEEMED',
              entityType: 'GiftVoucher',
              entityId: voucher.id,
              metadata: { code: voucher.code, redeemedMinor: params.input.amountMinor },
            },
          });
          return next;
        });
        return serializeSafeJson(updated);
      },
    });
  }

  // --- Loyalty Points & Customer-Specific Pricing ---

  async adjustLoyaltyPoints(params: {
    db: TenantPrismaClient;
    input: AdjustLoyaltyPointsInput;
    actorUserId: string;
  }) {
    const result = await params.db.$transaction(async (tx) => {
      const cust = await tx.customer.findUnique({ where: { id: params.input.customerId } });
      if (!cust) {
        throw new NotFoundException({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found' });
      }
      const nextPoints = cust.loyaltyPoints + params.input.pointsDelta;
      if (nextPoints < 0) {
        throw new BadRequestException({
          code: 'INSUFFICIENT_LOYALTY_POINTS',
          message: `Customer only has ${cust.loyaltyPoints} loyalty points available`,
        });
      }
      await tx.customer.update({ where: { id: cust.id }, data: { loyaltyPoints: nextPoints } });
      const txn = await tx.loyaltyTransaction.create({
        data: {
          customerId: cust.id,
          saleId: params.input.saleId,
          pointsDelta: params.input.pointsDelta,
          balanceAfter: nextPoints,
          reason: params.input.reason,
          createdById: params.actorUserId,
        },
      });
      return txn;
    });
    return serializeSafeJson(result);
  }

  async listLoyaltyHistory(db: TenantPrismaClient, customerId: string) {
    const items = await db.loyaltyTransaction.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(items);
  }

  async setCustomerPrice(params: {
    db: TenantPrismaClient;
    input: SetCustomerPriceInput;
    actorUserId: string;
  }) {
    const upserted = await params.db.customerPrice.upsert({
      where: {
        customerId_variantId: {
          customerId: params.input.customerId,
          variantId: params.input.variantId,
        },
      },
      create: {
        customerId: params.input.customerId,
        variantId: params.input.variantId,
        priceMinor: BigInt(params.input.priceMinor),
      },
      update: { priceMinor: BigInt(params.input.priceMinor) },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'PRICING.CUSTOMER_PRICE_SET',
        entityType: 'CustomerPrice',
        entityId: upserted.id,
        metadata: params.input,
      },
    });
    return serializeSafeJson(upserted);
  }
}
