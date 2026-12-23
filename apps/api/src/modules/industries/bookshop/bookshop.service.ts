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
import { isValidIsbn } from '@nexora/utilities';
import type {
  ConsignmentActionInput,
  CreateSchoolBooklistInput,
  ReceiveConsignmentStockInput,
  UpsertBookMetadataInput,
} from '@nexora/validation';

/**
 * Product 13 — Bookshop POS Service.
 * Validates ISBN-10 / ISBN-13 checksums via @nexora/utilities, manages school booklists,
 * and maintains strictly segregated Publisher Consignment inventory separate from owned stock.
 */
@Injectable()
export class BookshopService {
  private normalizeIsbn(raw: string): string {
    return raw.replace(/[-\s]/g, '').toUpperCase();
  }

  async upsertBookMetadata(params: {
    db: TenantPrismaClient;
    input: UpsertBookMetadataInput;
    actorUserId: string;
  }) {
    const product = await params.db.product.findUnique({
      where: { id: params.input.productId },
      include: { variants: { orderBy: { createdAt: 'asc' }, take: 1 } },
    });
    if (!product) {
      throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Book product not found' });
    }

    let normalized10: string | undefined;
    let normalized13: string | undefined;

    if (params.input.isbn10) {
      const cleaned = this.normalizeIsbn(params.input.isbn10);
      if (cleaned.length !== 10 || !isValidIsbn(cleaned)) {
        throw new BadRequestException({
          code: 'INVALID_ISBN10',
          message: `Invalid ISBN-10 check digit or format: ${params.input.isbn10}`,
        });
      }
      normalized10 = cleaned;
    }

    if (params.input.isbn13) {
      const cleaned = this.normalizeIsbn(params.input.isbn13);
      if (cleaned.length !== 13 || !isValidIsbn(cleaned)) {
        throw new BadRequestException({
          code: 'INVALID_ISBN13',
          message: `Invalid ISBN-13 check digit or format: ${params.input.isbn13}`,
        });
      }
      normalized13 = cleaned;
    }

    const meta = await params.db.$transaction(async (tx) => {
      const saved = await tx.bookMetadata.upsert({
        where: { productId: product.id },
        create: {
          productId: product.id,
          isbn10: normalized10,
          isbn13: normalized13,
          author: params.input.author,
          publisher: params.input.publisher,
          edition: params.input.edition,
          publicationYear: params.input.publicationYear,
          language: params.input.language,
          genre: params.input.genre,
          subject: params.input.subject,
          schoolGrade: params.input.schoolGrade,
          isStationery: params.input.isStationery,
        },
        update: {
          isbn10: normalized10,
          isbn13: normalized13,
          author: params.input.author,
          publisher: params.input.publisher,
          edition: params.input.edition,
          publicationYear: params.input.publicationYear,
          language: params.input.language,
          genre: params.input.genre,
          subject: params.input.subject,
          schoolGrade: params.input.schoolGrade,
          isStationery: params.input.isStationery,
        },
        include: { product: { include: { variants: { include: { barcodes: true } } } } },
      });

      // Automatically link valid ISBN-13 to primary variant barcode for instant POS scanning
      const primaryVariant = product.variants[0];
      if (normalized13 && primaryVariant) {
        const existingBarcode = await tx.productBarcode.findUnique({
          where: { barcode: normalized13 },
        });
        if (!existingBarcode) {
          await tx.productBarcode.create({
            data: { variantId: primaryVariant.id, barcode: normalized13 },
          });
        }
      }

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'BOOKSHOP.METADATA_UPSERTED',
          entityType: 'BookMetadata',
          entityId: saved.id,
          metadata: { isbn10: normalized10 ?? null, isbn13: normalized13 ?? null, author: saved.author },
        },
      });

      return saved;
    });

    return meta;
  }

  async searchBooks(
    db: TenantPrismaClient,
    filters: {
      query?: string;
      publisher?: string;
      schoolGrade?: string;
      subject?: string;
      isStationery?: boolean;
    },
  ) {
    const q = filters.query?.trim();
    const cleanedIsbn = q ? this.normalizeIsbn(q) : undefined;
    return db.bookMetadata.findMany({
      where: {
        publisher: filters.publisher?.trim()
          ? { contains: filters.publisher.trim(), mode: 'insensitive' }
          : undefined,
        schoolGrade: filters.schoolGrade?.trim()
          ? { contains: filters.schoolGrade.trim(), mode: 'insensitive' }
          : undefined,
        subject: filters.subject?.trim()
          ? { contains: filters.subject.trim(), mode: 'insensitive' }
          : undefined,
        isStationery: filters.isStationery,
        ...(q
          ? {
              OR: [
                { isbn10: { contains: cleanedIsbn ?? q, mode: 'insensitive' } },
                { isbn13: { contains: cleanedIsbn ?? q, mode: 'insensitive' } },
                { author: { contains: q, mode: 'insensitive' } },
                { publisher: { contains: q, mode: 'insensitive' } },
                { product: { name: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        product: {
          include: {
            variants: { include: { balances: true, barcodes: true } },
            category: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
  }

  async listSchoolBooklists(db: TenantPrismaClient, schoolGrade?: string) {
    const lists = await db.schoolBooklist.findMany({
      where: {
        isActive: true,
        schoolGrade: schoolGrade?.trim()
          ? { contains: schoolGrade.trim(), mode: 'insensitive' }
          : undefined,
      },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const variantIds = Array.from(
      new Set(lists.flatMap((l) => l.items.map((i) => i.variantId))),
    );
    const variants = variantIds.length
      ? await db.productVariant.findMany({
          where: { id: { in: variantIds } },
          include: { product: { include: { bookMetadata: true } } },
        })
      : [];
    const variantMap = new Map(variants.map((v) => [v.id, v]));

    return lists.map((l) => {
      let bundleTotalMinor = 0n;
      const enrichedItems = l.items.map((item) => {
        const v = variantMap.get(item.variantId);
        const unitMinor = v?.sellingPriceMinor ?? 0n;
        bundleTotalMinor += unitMinor * BigInt(item.quantity);
        return {
          ...item,
          variantName: v?.name ?? item.variantId,
          sku: v?.sku ?? '',
          isbn13: v?.product.bookMetadata?.isbn13 ?? null,
          unitPriceMinor: Number(unitMinor),
        };
      });
      return {
        ...l,
        items: enrichedItems,
        bundleTotalMinor: Number(bundleTotalMinor),
      };
    });
  }

  async createSchoolBooklist(params: {
    db: TenantPrismaClient;
    input: CreateSchoolBooklistInput;
    actorUserId: string;
  }) {
    const list = await params.db.schoolBooklist.create({
      data: {
        code: params.input.code,
        name: params.input.name,
        schoolName: params.input.schoolName,
        schoolGrade: params.input.schoolGrade,
        academicYear: params.input.academicYear,
        items: {
          create: params.input.items.map((i) => ({
            variantId: i.variantId,
            quantity: i.quantity,
          })),
        },
      },
      include: { items: true },
    });

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'BOOKSHOP.BOOKLIST_CREATED',
        entityType: 'SchoolBooklist',
        entityId: list.id,
        metadata: { code: list.code, schoolGrade: list.schoolGrade, itemCount: list.items.length },
      },
    });
    return list;
  }

  /**
   * Segregated Publisher Consignment Intake.
   * Deliberately does NOT modify owned `InventoryBalance` so financial stock valuations
   * keep publisher-owned consignment books strictly separate from shop-owned assets.
   */
  async receiveConsignmentStock(params: {
    db: TenantPrismaClient;
    input: ReceiveConsignmentStockInput;
    actorUserId: string;
  }) {
    const [supplier, variant] = await Promise.all([
      params.db.supplier.findUnique({ where: { id: params.input.supplierId } }),
      params.db.productVariant.findUnique({ where: { id: params.input.variantId } }),
    ]);
    if (!supplier) {
      throw new NotFoundException({ code: 'SUPPLIER_NOT_FOUND', message: 'Publisher/Supplier not found' });
    }
    if (!variant) {
      throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Book variant not found' });
    }

    const consignment = await params.db.consignmentStock.create({
      data: {
        consignmentRef: `CNS-${Date.now().toString(36).toUpperCase()}`,
        supplierId: params.input.supplierId,
        warehouseId: params.input.warehouseId,
        variantId: params.input.variantId,
        receivedQty: params.input.quantityDecimal,
        unitCostMinor: BigInt(params.input.unitCostMinor),
        status: 'ACTIVE',
      },
    });

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'BOOKSHOP.CONSIGNMENT_RECEIVED',
        entityType: 'ConsignmentStock',
        entityId: consignment.id,
        metadata: {
          consignmentRef: consignment.consignmentRef,
          receivedQty: params.input.quantityDecimal,
          unitCostMinor: params.input.unitCostMinor,
        },
      },
    });
    return consignment;
  }

  async listConsignmentStock(db: TenantPrismaClient, supplierId?: string, status?: string) {
    const rows = await db.consignmentStock.findMany({
      where: {
        supplierId: supplierId || undefined,
        status: (status as never) || undefined,
      },
      orderBy: { receivedAt: 'desc' },
      take: 100,
    });
    const supplierIds = Array.from(new Set(rows.map((r) => r.supplierId)));
    const variantIds = Array.from(new Set(rows.map((r) => r.variantId)));
    const [suppliers, variants] = await Promise.all([
      supplierIds.length ? db.supplier.findMany({ where: { id: { in: supplierIds } } }) : [],
      variantIds.length ? db.productVariant.findMany({ where: { id: { in: variantIds } } }) : [],
    ]);
    const supMap = new Map(suppliers.map((s) => [s.id, s]));
    const varMap = new Map(variants.map((v) => [v.id, v]));

    return rows.map((r) => {
      const rec = parseQuantityScaled(r.receivedQty.toString());
      const sold = parseQuantityScaled(r.soldQty.toString());
      const ret = parseQuantityScaled(r.returnedQty.toString());
      const set = parseQuantityScaled(r.settledQty.toString());
      const remainingScaled = rec - sold - ret;
      const unsettledScaled = sold - set;
      const payableMinor = multiplyMinorByQuantity(
        Number(r.unitCostMinor),
        formatQuantityScaled(unsettledScaled > 0n ? unsettledScaled : 0n),
      );
      return {
        ...r,
        supplierName: supMap.get(r.supplierId)?.name ?? r.supplierId,
        variantName: varMap.get(r.variantId)?.name ?? r.variantId,
        sku: varMap.get(r.variantId)?.sku ?? '',
        remainingQty: formatQuantityScaled(remainingScaled > 0n ? remainingScaled : 0n),
        unsettledQty: formatQuantityScaled(unsettledScaled > 0n ? unsettledScaled : 0n),
        unsettledPayableMinor: Number(payableMinor),
      };
    });
  }

  async recordConsignmentSale(params: {
    db: TenantPrismaClient;
    consignmentId: string;
    input: ConsignmentActionInput;
    actorUserId: string;
  }) {
    return params.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{ id: string; receivedQty: string; soldQty: string; returnedQty: string; status: string }>
      >`
        SELECT id, "receivedQty"::text, "soldQty"::text, "returnedQty"::text, status
        FROM consignment_stock WHERE id = ${params.consignmentId} FOR UPDATE
      `;
      const row = locked[0];
      if (!row) {
        throw new NotFoundException({ code: 'CONSIGNMENT_NOT_FOUND', message: 'Consignment lot not found' });
      }
      const qtyScaled = parseQuantityScaled(params.input.quantityDecimal);
      const availableScaled =
        parseQuantityScaled(row.receivedQty) -
        parseQuantityScaled(row.soldQty) -
        parseQuantityScaled(row.returnedQty);
      if (qtyScaled > availableScaled) {
        throw new ConflictException({
          code: 'INSUFFICIENT_CONSIGNMENT_QTY',
          message: `Requested qty (${params.input.quantityDecimal}) exceeds consignment on-hand (${formatQuantityScaled(availableScaled)}).`,
        });
      }
      const nextSold = formatQuantityScaled(parseQuantityScaled(row.soldQty) + qtyScaled);
      const updated = await tx.consignmentStock.update({
        where: { id: row.id },
        data: { soldQty: nextSold },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'BOOKSHOP.CONSIGNMENT_SOLD',
          entityType: 'ConsignmentStock',
          entityId: row.id,
          metadata: { soldQtyDelta: params.input.quantityDecimal, notes: params.input.notes ?? null },
        },
      });
      return updated;
    });
  }

  async returnUnsoldConsignment(params: {
    db: TenantPrismaClient;
    consignmentId: string;
    input: ConsignmentActionInput;
    actorUserId: string;
  }) {
    return params.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{ id: string; receivedQty: string; soldQty: string; returnedQty: string; settledQty: string }>
      >`
        SELECT id, "receivedQty"::text, "soldQty"::text, "returnedQty"::text, "settledQty"::text
        FROM consignment_stock WHERE id = ${params.consignmentId} FOR UPDATE
      `;
      const row = locked[0];
      if (!row) {
        throw new NotFoundException({ code: 'CONSIGNMENT_NOT_FOUND', message: 'Consignment lot not found' });
      }
      const qtyScaled = parseQuantityScaled(params.input.quantityDecimal);
      const availableScaled =
        parseQuantityScaled(row.receivedQty) -
        parseQuantityScaled(row.soldQty) -
        parseQuantityScaled(row.returnedQty);
      if (qtyScaled > availableScaled) {
        throw new ConflictException({
          code: 'INSUFFICIENT_CONSIGNMENT_RETURN_QTY',
          message: `Cannot return more unsold copies than available (${formatQuantityScaled(availableScaled)}).`,
        });
      }
      const nextReturnedScaled = parseQuantityScaled(row.returnedQty) + qtyScaled;
      const remainingAfter = availableScaled - qtyScaled;
      const allSoldSettled = parseQuantityScaled(row.soldQty) === parseQuantityScaled(row.settledQty);
      const nextStatus =
        remainingAfter === 0n && allSoldSettled
          ? parseQuantityScaled(row.soldQty) > 0n
            ? 'SETTLED'
            : 'RETURNED'
          : 'ACTIVE';

      const updated = await tx.consignmentStock.update({
        where: { id: row.id },
        data: {
          returnedQty: formatQuantityScaled(nextReturnedScaled),
          status: nextStatus,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'BOOKSHOP.CONSIGNMENT_RETURNED',
          entityType: 'ConsignmentStock',
          entityId: row.id,
          metadata: { returnedQtyDelta: params.input.quantityDecimal, status: nextStatus },
        },
      });
      return updated;
    });
  }

  async settleConsignment(params: {
    db: TenantPrismaClient;
    consignmentId: string;
    input: ConsignmentActionInput;
    actorUserId: string;
  }) {
    return params.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          receivedQty: string;
          soldQty: string;
          returnedQty: string;
          settledQty: string;
          unitCostMinor: bigint;
        }>
      >`
        SELECT id, "receivedQty"::text, "soldQty"::text, "returnedQty"::text, "settledQty"::text, "unitCostMinor"
        FROM consignment_stock WHERE id = ${params.consignmentId} FOR UPDATE
      `;
      const row = locked[0];
      if (!row) {
        throw new NotFoundException({ code: 'CONSIGNMENT_NOT_FOUND', message: 'Consignment lot not found' });
      }
      const qtyScaled = parseQuantityScaled(params.input.quantityDecimal);
      const unsettledScaled = parseQuantityScaled(row.soldQty) - parseQuantityScaled(row.settledQty);
      if (qtyScaled > unsettledScaled) {
        throw new ConflictException({
          code: 'CONSIGNMENT_OVER_SETTLEMENT',
          message: `Cannot settle ${params.input.quantityDecimal}; only ${formatQuantityScaled(unsettledScaled)} sold copies remain unsettled.`,
        });
      }

      const nextSettledScaled = parseQuantityScaled(row.settledQty) + qtyScaled;
      const remainingOnHand =
        parseQuantityScaled(row.receivedQty) -
        parseQuantityScaled(row.soldQty) -
        parseQuantityScaled(row.returnedQty);
      const nextStatus =
        remainingOnHand === 0n && nextSettledScaled === parseQuantityScaled(row.soldQty)
          ? 'SETTLED'
          : 'ACTIVE';
      const settlementAmountMinor = multiplyMinorByQuantity(
        Number(row.unitCostMinor),
        params.input.quantityDecimal,
      );

      const updated = await tx.consignmentStock.update({
        where: { id: row.id },
        data: {
          settledQty: formatQuantityScaled(nextSettledScaled),
          status: nextStatus,
        },
      });

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'BOOKSHOP.CONSIGNMENT_SETTLED',
          entityType: 'ConsignmentStock',
          entityId: row.id,
          metadata: {
            settledQtyDelta: params.input.quantityDecimal,
            settlementAmountMinor: Number(settlementAmountMinor),
            status: nextStatus,
          },
        },
      });
      return { consignment: updated, settlementAmountMinor: Number(settlementAmountMinor) };
    });
  }

  async getConsignmentAndBookReports(db: TenantPrismaClient) {
    const [consignments, ownedBalances] = await Promise.all([
      this.listConsignmentStock(db),
      db.inventoryBalance.findMany({
        where: { variant: { product: { bookMetadata: { isNot: null } } } },
      }),
    ]);

    let ownedInventoryValuationMinor = 0n;
    let ownedBookUnitsScaled = 0n;
    for (const b of ownedBalances) {
      const q = parseQuantityScaled(b.quantityOnHand.toString());
      if (q > 0n) {
        ownedBookUnitsScaled += q;
        ownedInventoryValuationMinor += multiplyMinorByQuantity(
          Number(b.weightedAvgCostMinor),
          b.quantityOnHand.toString(),
        );
      }
    }

    let consignmentOnHandValueMinor = 0n;
    let totalUnsettledPublisherPayableMinor = 0n;
    let totalSettledPublisherMinor = 0n;

    for (const c of consignments) {
      consignmentOnHandValueMinor += multiplyMinorByQuantity(
        Number(c.unitCostMinor),
        c.remainingQty,
      );
      totalUnsettledPublisherPayableMinor += BigInt(c.unsettledPayableMinor);
      totalSettledPublisherMinor += multiplyMinorByQuantity(
        Number(c.unitCostMinor),
        c.settledQty.toString(),
      );
    }

    return {
      ownedInventory: {
        unitsOnHand: Number(ownedBookUnitsScaled) / 10000,
        valuationMinor: Number(ownedInventoryValuationMinor),
      },
      consignmentObligations: {
        activeLots: consignments.filter((c) => c.status === 'ACTIVE').length,
        onHandPublisherOwnedValueMinor: Number(consignmentOnHandValueMinor),
        unsettledPayableMinor: Number(totalUnsettledPublisherPayableMinor),
        settledPayableMinor: Number(totalSettledPublisherMinor),
      },
    };
  }
}
