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
  multiplyQuantity,
  parseQuantityScaled,
} from '@nexora/money';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import type {
  CreateProjectAccountInput,
  CreateQuotationInput,
  CreateSalesOrderInput,
  CreateWarrantyRecordInput,
  DispatchDeliveryNoteInput,
  InvoiceDeliveryNoteInput,
  RecordChequeInput,
  RecordCustomerAdvanceInput,
  UpsertPriceTierInput,
} from '@nexora/validation';
import { nextDocumentNumber } from '../../../common/documents/document-number';
import { serializeSafeJson } from '../../../common/filters/global-exception.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { InventoryService } from '../../inventory/inventory.service';

/**
 * Reusable B2B / Trade Engine shared by Product 05 (Hardware POS) & Product 07 (Wholesale POS).
 * Enforces base-unit inventory conversion consistency and guarantees single stock deduction
 * across Quotation -> Sales Order -> Partial Delivery Dispatch -> Invoice.
 */
@Injectable()
export class TradeService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
  ) {}

  /** Multiplies two scaled decimal strings (e.g. `2.5` boxes * `12` pcs/box = `30.0000` base pcs). */
  /** Resolves authoritative unit price using CustomerPrice -> Wholesale PriceTier -> wholesale/retail price. */
  async resolveTradeUnitPriceMinor(params: {
    db: TenantPrismaClient;
    variantId: string;
    quantityDecimal: string;
    customerId?: string;
    overrideUnitPriceMinor?: number;
  }): Promise<number> {
    if (params.overrideUnitPriceMinor !== undefined) return params.overrideUnitPriceMinor;

    const variant = await params.db.productVariant.findUnique({ where: { id: params.variantId } });
    if (!variant) {
      throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Variant not found' });
    }

    if (params.customerId) {
      const custPrice = await params.db.customerPrice.findUnique({
        where: {
          customerId_variantId: { customerId: params.customerId, variantId: params.variantId },
        },
      });
      if (custPrice) return Number(custPrice.priceMinor);
    }

    const tiers = await params.db.priceTier.findMany({
      where: { variantId: params.variantId, isActive: true },
      orderBy: { minQty: 'desc' },
    });
    const qtyScaled = parseQuantityScaled(params.quantityDecimal);
    const matchedTier = tiers.find((t) => qtyScaled >= parseQuantityScaled(t.minQty.toString()));
    if (matchedTier) return Number(matchedTier.unitPriceMinor);

    return Number(variant.wholesalePriceMinor ?? variant.sellingPriceMinor);
  }

  // --- Contractor & Project Accounts ---

  async listProjectAccounts(db: TenantPrismaClient, customerId?: string) {
    const items = await db.projectAccount.findMany({
      where: { isActive: true, ...(customerId ? { customerId } : {}) },
      include: { customer: { select: { code: true, name: true, phone: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return serializeSafeJson(items);
  }

  async createProjectAccount(params: {
    db: TenantPrismaClient;
    input: CreateProjectAccountInput;
    actorUserId: string;
  }) {
    const code = `PRJ-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
    const project = await params.db.projectAccount.create({
      data: {
        code,
        customerId: params.input.customerId,
        projectName: params.input.projectName,
        siteAddress: params.input.siteAddress,
        creditLimitMinor: BigInt(params.input.creditLimitMinor),
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'TRADE.PROJECT_CREATED',
        entityType: 'ProjectAccount',
        entityId: project.id,
        metadata: { code, projectName: project.projectName },
      },
    });
    return serializeSafeJson(project);
  }

  // --- Wholesale / Trade Quantity Price Tiers ---

  async listPriceTiers(db: TenantPrismaClient, variantId?: string) {
    const items = await db.priceTier.findMany({
      where: { isActive: true, ...(variantId ? { variantId } : {}) },
      orderBy: [{ variantId: 'asc' }, { minQty: 'asc' }],
    });
    return serializeSafeJson(items);
  }

  async upsertPriceTier(params: {
    db: TenantPrismaClient;
    input: UpsertPriceTierInput;
    actorUserId: string;
  }) {
    const tier = await params.db.priceTier.upsert({
      where: {
        variantId_minQty: {
          variantId: params.input.variantId,
          minQty: params.input.minQtyDecimal,
        },
      },
      create: {
        variantId: params.input.variantId,
        tierName: params.input.tierName,
        minQty: params.input.minQtyDecimal,
        unitPriceMinor: BigInt(params.input.unitPriceMinor),
        isTradeOnly: params.input.isTradeOnly,
      },
      update: {
        tierName: params.input.tierName,
        unitPriceMinor: BigInt(params.input.unitPriceMinor),
        isTradeOnly: params.input.isTradeOnly,
        isActive: true,
      },
    });
    return serializeSafeJson(tier);
  }

  // --- Quotations -> Approval -> Sales Order Conversion ---

  async listQuotations(db: TenantPrismaClient, branchIds: string[]) {
    const items = await db.quotation.findMany({
      where: { branchId: { in: branchIds } },
      include: {
        customer: { select: { name: true, phone: true } },
        projectAccount: { select: { code: true, projectName: true } },
        lines: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async createQuotation(params: {
    db: TenantPrismaClient;
    input: CreateQuotationInput;
    actorUserId: string;
  }) {
    const preparedLines: Array<{
      variantId: string;
      itemNameSnapshot: string;
      quantity: string;
      unitCode: string;
      conversionFactor: string;
      unitPriceMinor: bigint;
      lineTotalMinor: bigint;
    }> = [];
    let subtotalBig = 0n;

    for (const l of params.input.lines) {
      const variant = await params.db.productVariant.findUnique({ where: { id: l.variantId } });
      if (!variant) {
        throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: `Variant ${l.variantId} not found` });
      }
      const unitMinor = await this.resolveTradeUnitPriceMinor({
        db: params.db,
        variantId: l.variantId,
        quantityDecimal: l.quantityDecimal,
        customerId: params.input.customerId,
        overrideUnitPriceMinor: l.overrideUnitPriceMinor,
      });
      const lineTotal = multiplyMinorByQuantity(unitMinor, l.quantityDecimal);
      subtotalBig += lineTotal;
      preparedLines.push({
        variantId: variant.id,
        itemNameSnapshot: variant.name,
        quantity: l.quantityDecimal,
        unitCode: l.unitCode,
        conversionFactor: l.conversionFactorDecimal,
        unitPriceMinor: BigInt(unitMinor),
        lineTotalMinor: lineTotal,
      });
    }

    const validUntil = new Date(Date.now() + params.input.validDays * 86_400_000);

    const qt = await params.db.$transaction(async (tx) => {
      const quotationNumber = await nextDocumentNumber(
        tx,
        'QUOTATION',
        `QT-${Date.now().toString().slice(-7)}-${Math.floor(Math.random() * 90 + 10)}`,
      );
      return tx.quotation.create({
        data: {
        quotationNumber,
        branchId: params.input.branchId,
        customerId: params.input.customerId,
        projectAccountId: params.input.projectAccountId,
        status: 'DRAFT',
        validUntil,
        subtotalMinor: subtotalBig,
        grandTotalMinor: subtotalBig,
        notes: params.input.notes,
        createdById: params.actorUserId,
        lines: { create: preparedLines },
        },
        include: { lines: true },
      });
    });

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'TRADE.QUOTATION_CREATED',
        entityType: 'Quotation',
        entityId: qt.id,
        metadata: { quotationNumber: qt.quotationNumber, grandTotalMinor: Number(subtotalBig) },
      },
    });
    return serializeSafeJson(qt);
  }

  async approveQuotation(db: TenantPrismaClient, quotationId: string, actorUserId: string) {
    const qt = await db.quotation.findUnique({ where: { id: quotationId } });
    if (!qt || (qt.status !== 'DRAFT' && qt.status !== 'SENT')) {
      throw new BadRequestException({
        code: 'QUOTATION_NOT_APPROVABLE',
        message: 'Only DRAFT or SENT quotations may be approved',
      });
    }
    const updated = await db.quotation.update({
      where: { id: qt.id },
      data: { status: 'APPROVED', approvedById: actorUserId, approvedAt: new Date() },
    });
    return serializeSafeJson(updated);
  }

  async convertQuotationToSalesOrder(params: {
    db: TenantPrismaClient;
    quotationId: string;
    warehouseId: string;
    customerPoRef?: string;
    salesRepId?: string;
    deliveryDate?: string;
    routeLabel?: string;
    reserveStock: boolean;
    actorUserId: string;
  }) {
    const qt = await params.db.quotation.findUnique({
      where: { id: params.quotationId },
      include: { lines: true },
    });
    if (!qt || qt.status !== 'APPROVED') {
      throw new BadRequestException({
        code: 'QUOTATION_MUST_BE_APPROVED',
        message: 'Approve the quotation before converting to a Sales Order',
      });
    }

    const order = (await this.createSalesOrder({
      db: params.db,
      actorUserId: params.actorUserId,
      input: {
        branchId: qt.branchId,
        warehouseId: params.warehouseId,
        customerId: qt.customerId,
        projectAccountId: qt.projectAccountId ?? undefined,
        quotationId: qt.id,
        customerPoRef: params.customerPoRef,
        salesRepId: params.salesRepId,
        deliveryDate: params.deliveryDate,
        routeLabel: params.routeLabel,
        reserveStock: params.reserveStock,
        notes: qt.notes ?? undefined,
        lines: qt.lines.map((l) => ({
          variantId: l.variantId,
          quantityDecimal: l.quantity.toString(),
          unitCode: l.unitCode,
          conversionFactorDecimal: l.conversionFactor.toString(),
          overrideUnitPriceMinor: Number(l.unitPriceMinor),
        })),
      },
    })) as unknown as { id: string };

    return order;
  }

  // --- Sales Orders & Backorders ---

  async listSalesOrders(db: TenantPrismaClient, branchIds: string[]) {
    const items = await db.salesOrder.findMany({
      where: { branchId: { in: branchIds } },
      include: {
        customer: { select: { name: true, phone: true } },
        projectAccount: { select: { code: true, projectName: true } },
        lines: true,
        deliveryNotes: { select: { id: true, deliveryNumber: true, status: true, invoicedSaleId: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async createSalesOrder(params: {
    db: TenantPrismaClient;
    input: CreateSalesOrderInput;
    actorUserId: string;
  }) {
    const preparedLines: Array<{
      variantId: string;
      itemNameSnapshot: string;
      orderedQty: string;
      unitCode: string;
      conversionFactor: string;
      baseUnitQty: string;
      unitPriceMinor: bigint;
      lineTotalMinor: bigint;
    }> = [];
    let grandTotalBig = 0n;

    for (const l of params.input.lines) {
      const variant = await params.db.productVariant.findUnique({ where: { id: l.variantId } });
      if (!variant) {
        throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: `Variant ${l.variantId} not found` });
      }
      const unitMinor = await this.resolveTradeUnitPriceMinor({
        db: params.db,
        variantId: l.variantId,
        quantityDecimal: l.quantityDecimal,
        customerId: params.input.customerId,
        overrideUnitPriceMinor: l.overrideUnitPriceMinor,
      });
      const lineTotal = multiplyMinorByQuantity(unitMinor, l.quantityDecimal);
      grandTotalBig += lineTotal;
      preparedLines.push({
        variantId: variant.id,
        itemNameSnapshot: variant.name,
        orderedQty: l.quantityDecimal,
        unitCode: l.unitCode,
        conversionFactor: l.conversionFactorDecimal,
        baseUnitQty: multiplyQuantity(l.quantityDecimal, l.conversionFactorDecimal),
        unitPriceMinor: BigInt(unitMinor),
        lineTotalMinor: lineTotal,
      });
    }

    const orderNumber = `SO-${Date.now().toString().slice(-7)}-${Math.floor(Math.random() * 90 + 10)}`;

    const order = await params.db.$transaction(async (tx) => {
      if (params.input.quotationId) {
        // One quotation becomes one order, even when the request is repeated
        const { count } = await tx.quotation.updateMany({
          where: { id: params.input.quotationId, status: 'APPROVED' },
          data: { status: 'CONVERTED' },
        });
        if (count === 0) {
          throw new ConflictException({
            code: 'QUOTATION_ALREADY_CONVERTED',
            message: 'This quotation is not approved or already has a sales order',
          });
        }
      }
      if (params.input.reserveStock) {
        for (const pl of preparedLines) {
          const locked = await tx.$queryRaw<
            Array<{ id: string; quantityOnHand: string; quantityReserved: string }>
          >`SELECT id, "quantityOnHand"::text AS "quantityOnHand", "quantityReserved"::text AS "quantityReserved"
             FROM inventory_balances
             WHERE "warehouseId" = ${params.input.warehouseId} AND "variantId" = ${pl.variantId}
             FOR UPDATE`;
          const bal = locked[0];
          const avail =
            parseQuantityScaled(bal?.quantityOnHand ?? '0') -
            parseQuantityScaled(bal?.quantityReserved ?? '0');
          const reqBase = parseQuantityScaled(pl.baseUnitQty);
          if (bal && avail >= reqBase) {
            await tx.inventoryBalance.update({
              where: { id: bal.id },
              data: {
                quantityReserved: formatQuantityScaled(
                  parseQuantityScaled(bal.quantityReserved) + reqBase,
                ),
              },
            });
          }
        }
      }

      const created = await tx.salesOrder.create({
        data: {
          orderNumber,
          branchId: params.input.branchId,
          warehouseId: params.input.warehouseId,
          customerId: params.input.customerId,
          projectAccountId: params.input.projectAccountId,
          quotationId: params.input.quotationId,
          customerPoRef: params.input.customerPoRef,
          salesRepId: params.input.salesRepId,
          reserveStock: params.input.reserveStock,
          deliveryDate: params.input.deliveryDate ? new Date(params.input.deliveryDate) : null,
          routeLabel: params.input.routeLabel,
          grandTotalMinor: grandTotalBig,
          notes: params.input.notes,
          createdById: params.actorUserId,
          lines: {
            create: preparedLines.map(({ baseUnitQty: _b, ...rest }) => rest),
          },
        },
        include: { lines: true },
      });
      if (params.input.quotationId) {
        await tx.quotation.update({
          where: { id: params.input.quotationId },
          data: { convertedOrderId: created.id },
        });
      }

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'TRADE.SALES_ORDER_CREATED',
          entityType: 'SalesOrder',
          entityId: created.id,
          metadata: { orderNumber, customerPoRef: params.input.customerPoRef },
        },
      });
      return created;
    });

    return serializeSafeJson(order);
  }

  async listBackorders(db: TenantPrismaClient, branchIds: string[]) {
    const orders = await db.salesOrder.findMany({
      where: {
        branchId: { in: branchIds },
        status: { in: ['OPEN', 'PARTIALLY_DELIVERED'] },
      },
      include: {
        customer: { select: { name: true, phone: true } },
        projectAccount: { select: { projectName: true } },
        lines: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    const backorders = orders.flatMap((o) =>
      o.lines
        .filter(
          (l) =>
            parseQuantityScaled(l.orderedQty.toString()) >
            parseQuantityScaled(l.deliveredQty.toString()),
        )
        .map((l) => ({
          salesOrderId: o.id,
          orderNumber: o.orderNumber,
          customerName: o.customer.name,
          projectName: o.projectAccount?.projectName ?? null,
          salesOrderLineId: l.id,
          itemName: l.itemNameSnapshot,
          unitCode: l.unitCode,
          orderedQty: Number(l.orderedQty),
          deliveredQty: Number(l.deliveredQty),
          backorderQty: Number(
            formatQuantityScaled(
              parseQuantityScaled(l.orderedQty.toString()) -
                parseQuantityScaled(l.deliveredQty.toString()),
            ),
          ),
        })),
    );
    return serializeSafeJson(backorders);
  }

  /**
   * Partial / Full Delivery Dispatch (Picking & Packing List):
   * Converts ordered unit (e.g. boxes, bags, cartons, metres) into consistent BASE inventory units,
   * releases reserved stock, and deducts inventory ONCE (`stockDeducted = true`).
   */
  async dispatchDeliveryNote(params: {
    db: TenantPrismaClient;
    input: DispatchDeliveryNoteInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: `TRADE_DELIVERY:${params.input.salesOrderId}`,
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const delivery = await params.db.$transaction(async (tx) => {
          // Two dispatches of one order must not both read the same remaining quantity
          await tx.$queryRaw`SELECT id FROM sales_orders WHERE id = ${params.input.salesOrderId} FOR UPDATE`;
          const order = await tx.salesOrder.findUnique({
            where: { id: params.input.salesOrderId },
            include: { lines: true },
          });
          if (!order || order.status === 'CANCELLED') {
            throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Active Sales Order not found' });
          }

          const lineMap = new Map(order.lines.map((l) => [l.id, l]));
          const deliveryNumber = await nextDocumentNumber(
            tx,
            'DELIVERY_NOTE',
            `DN-${Date.now().toString().slice(-7)}-${Math.floor(Math.random() * 90 + 10)}`,
          );
          const dnLines: Array<{
            salesOrderLineId: string;
            variantId: string;
            quantity: string;
            baseUnitQty: string;
            unitCode: string;
            conversionFactor: string;
          }> = [];

          for (const reqLine of params.input.lines) {
            const ol = lineMap.get(reqLine.salesOrderLineId);
            if (!ol) {
              throw new BadRequestException({
                code: 'ORDER_LINE_MISMATCH',
                message: 'Order line does not belong to this Sales Order',
              });
            }
            const orderedScaled = parseQuantityScaled(ol.orderedQty.toString());
            const deliveredScaled = parseQuantityScaled(ol.deliveredQty.toString());
            const dispatchScaled = parseQuantityScaled(reqLine.quantityDecimal);
            if (deliveredScaled + dispatchScaled > orderedScaled) {
              throw new BadRequestException({
                code: 'OVER_DELIVERY_BLOCKED',
                message: `Dispatch quantity exceeds remaining undelivered quantity for ${ol.itemNameSnapshot}`,
              });
            }

            const baseUnitQty = multiplyQuantity(
              reqLine.quantityDecimal,
              ol.conversionFactor.toString(),
            );

            // Release any reserved base-unit stock before deducting physical on-hand stock
            if (order.reserveStock) {
              const bal = await tx.inventoryBalance.findUnique({
                where: {
                  warehouseId_variantId: { warehouseId: order.warehouseId, variantId: ol.variantId },
                },
              });
              if (bal) {
                const nextRes =
                  parseQuantityScaled(bal.quantityReserved.toString()) -
                  parseQuantityScaled(baseUnitQty);
                await tx.inventoryBalance.update({
                  where: { id: bal.id },
                  data: { quantityReserved: formatQuantityScaled(nextRes < 0n ? 0n : nextRes) },
                });
              }
            }

            // Deduct base-unit stock ONCE at dispatch under PostgreSQL row lock
            await this.inventoryService.applyStockDeltaTx({
              tx,
              warehouseId: order.warehouseId,
              variantId: ol.variantId,
              quantityDeltaDecimal: `-${baseUnitQty}`,
              movementType: 'SALE',
              allowNegativeStock: false,
              referenceType: 'DeliveryNote',
              referenceId: deliveryNumber,
              notes: `Dispatched ${reqLine.quantityDecimal} ${ol.unitCode} (${baseUnitQty} base units) for ${order.orderNumber}`,
              actorUserId: params.actorUserId,
            });

            await tx.salesOrderLine.update({
              where: { id: ol.id },
              data: { deliveredQty: formatQuantityScaled(deliveredScaled + dispatchScaled) },
            });

            dnLines.push({
              salesOrderLineId: ol.id,
              variantId: ol.variantId,
              quantity: reqLine.quantityDecimal,
              baseUnitQty,
              unitCode: ol.unitCode,
              conversionFactor: ol.conversionFactor.toString(),
            });
          }

          const dn = await tx.deliveryNote.create({
            data: {
              deliveryNumber,
              idempotencyKey: params.input.idempotencyKey,
              salesOrderId: order.id,
              warehouseId: order.warehouseId,
              status: 'DISPATCHED',
              stockDeducted: true,
              vehicleRef: params.input.vehicleRef,
              driverName: params.input.driverName,
              dispatchedById: params.actorUserId,
              lines: { create: dnLines },
            },
            include: { lines: true },
          });

          const refreshedLines = await tx.salesOrderLine.findMany({
            where: { salesOrderId: order.id },
          });
          const allDelivered = refreshedLines.every(
            (l) =>
              parseQuantityScaled(l.deliveredQty.toString()) >=
              parseQuantityScaled(l.orderedQty.toString()),
          );
          await tx.salesOrder.update({
            where: { id: order.id },
            data: { status: allDelivered ? 'DELIVERED' : 'PARTIALLY_DELIVERED' },
          });

          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'TRADE.DELIVERY_DISPATCHED',
              entityType: 'DeliveryNote',
              entityId: dn.id,
              metadata: { deliveryNumber, orderNumber: order.orderNumber },
            },
          });
          return dn;
        });

        return serializeSafeJson(delivery);
      },
    });
  }

  /**
   * Delivery-Note-to-Invoice Conversion — STRICTLY PREVENTS DUPLICATE INVENTORY DEDUCTION!
   * Because inventory was already deducted once when the DeliveryNote was dispatched (`stockDeducted = true`),
   * invoicing the delivered quantities creates the immutable Sale, Invoice, Payments, Credit Balance,
   * optional Customer Advance allocation, and Sales Commission WITHOUT deducting stock a second time!
   */
  async invoiceDeliveryNote(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    input: InvoiceDeliveryNoteInput;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: `TRADE_INVOICE_DN:${params.input.deliveryNoteId}`,
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const result = await params.db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT o.id FROM sales_orders o
            JOIN delivery_notes d ON d."salesOrderId" = o.id
            WHERE d.id = ${params.input.deliveryNoteId} FOR UPDATE`;
          const dn = await tx.deliveryNote.findUnique({
            where: { id: params.input.deliveryNoteId },
            include: {
              lines: true,
              salesOrder: { include: { lines: true, customer: true } },
            },
          });
          if (!dn) {
            throw new NotFoundException({ code: 'DELIVERY_NOTE_NOT_FOUND', message: 'Delivery Note not found' });
          }
          if (dn.invoicedSaleId) {
            throw new ConflictException({
              code: 'DELIVERY_NOTE_ALREADY_INVOICED',
              message: `Delivery Note ${dn.deliveryNumber} was already invoiced`,
            });
          }

          const order = dn.salesOrder;
          await tx.$queryRaw`SELECT id FROM register_shifts WHERE id = ${params.input.registerShiftId} FOR UPDATE`;
          const shift = await tx.registerShift.findUnique({
            where: { id: params.input.registerShiftId },
          });
          if (
            !shift ||
            shift.status !== 'OPEN' ||
            shift.branchId !== order.branchId ||
            shift.terminalId !== params.input.terminalId
          ) {
            throw new BadRequestException({
              code: 'REGISTER_SHIFT_NOT_OPEN',
              message: "An open register shift at this order's branch is required to invoice",
            });
          }
          const olMap = new Map(order.lines.map((l) => [l.id, l]));

          let grandTotalBig = 0n;
          let totalCogsBig = 0n;
          const saleLineCreates: Array<{
            variantId: string;
            itemNameSnapshot: string;
            skuSnapshot: string;
            quantity: string;
            unitPriceMinor: bigint;
            unitCostMinor: bigint;
            lineTotalMinor: bigint;
            notes: string;
          }> = [];

          for (const dnl of dn.lines) {
            const ol = olMap.get(dnl.salesOrderLineId)!;
            const variant = await tx.productVariant.findUniqueOrThrow({ where: { id: dnl.variantId } });
            const bal = await tx.inventoryBalance.findUnique({
              where: { warehouseId_variantId: { warehouseId: dn.warehouseId, variantId: dnl.variantId } },
            });
            const unitCostMinor = Number(bal?.weightedAvgCostMinor || variant.costMinor);
            const lineTotal = multiplyMinorByQuantity(Number(ol.unitPriceMinor), dnl.quantity.toString());
            grandTotalBig += lineTotal;
            totalCogsBig += multiplyMinorByQuantity(unitCostMinor, dnl.baseUnitQty.toString());

            saleLineCreates.push({
              variantId: dnl.variantId,
              itemNameSnapshot: `${ol.itemNameSnapshot} (${dnl.unitCode})`,
              skuSnapshot: variant.sku,
              quantity: dnl.quantity.toString(),
              unitPriceMinor: ol.unitPriceMinor,
              // Cost of one sold unit, e.g. a box of 100, to match the quantity on this line
              unitCostMinor: multiplyMinorByQuantity(unitCostMinor, dnl.conversionFactor.toString()),
              lineTotalMinor: lineTotal,
              notes: `Invoiced from ${dn.deliveryNumber} (stock deducted at dispatch)`,
            });

            await tx.salesOrderLine.update({
              where: { id: ol.id },
              data: {
                invoicedQty: formatQuantityScaled(
                  parseQuantityScaled(ol.invoicedQty.toString()) +
                    parseQuantityScaled(dnl.quantity.toString()),
                ),
              },
            });
          }

          // Optional customer advance allocation
          let advanceAppliedBig = 0n;
          if (params.input.applyAdvanceId) {
            await tx.$queryRaw`SELECT id FROM customer_advances WHERE id = ${params.input.applyAdvanceId} FOR UPDATE`;
            const adv = await tx.customerAdvance.findUnique({
              where: { id: params.input.applyAdvanceId },
            });
            if (!adv || adv.customerId !== order.customerId || adv.remainingMinor <= 0n) {
              throw new BadRequestException({
                code: 'INVALID_CUSTOMER_ADVANCE',
                message: 'Valid customer advance balance not found',
              });
            }
            advanceAppliedBig =
              adv.remainingMinor >= grandTotalBig ? grandTotalBig : adv.remainingMinor;
            await tx.customerAdvance.update({
              where: { id: adv.id },
              data: { remainingMinor: adv.remainingMinor - advanceAppliedBig },
            });
          }

          const explicitPayBig = params.input.payments.reduce((s, p) => s + BigInt(p.amountMinor), 0n);
          const remainingCreditBig = grandTotalBig - advanceAppliedBig - explicitPayBig;
          if (remainingCreditBig < 0n) {
            throw new BadRequestException({
              code: 'PAYMENT_EXCEEDS_TOTAL',
              message: 'The payment is higher than the amount due on this delivery',
            });
          }

          // Enforce credit limit when invoice carries unpaid credit balance
          const creditPaymentsBig =
            params.input.payments
              .filter((p) => p.method === 'CREDIT')
              .reduce((s, p) => s + BigInt(p.amountMinor), 0n) +
            (remainingCreditBig > 0n ? remainingCreditBig : 0n);

          if (creditPaymentsBig > 0n) {
            await tx.$queryRaw`SELECT id FROM customers WHERE id = ${order.customerId} FOR UPDATE`;
            const cust = await tx.customer.findUniqueOrThrow({ where: { id: order.customerId } });
            const nextCustBal = cust.balanceMinor + creditPaymentsBig;
            if (cust.creditLimitMinor > 0n && nextCustBal > cust.creditLimitMinor) {
              throw new BadRequestException({
                code: 'CREDIT_LIMIT_EXCEEDED',
                message: 'Invoicing this delivery exceeds customer credit limit',
              });
            }
            await tx.customer.update({
              where: { id: cust.id },
              data: { balanceMinor: nextCustBal },
            });
            if (order.projectAccountId) {
              await tx.projectAccount.update({
                where: { id: order.projectAccountId },
                data: { balanceMinor: { increment: creditPaymentsBig } },
              });
            }
          }

          const suffix = `${Date.now().toString().slice(-8)}-${Math.floor(Math.random() * 900 + 100)}`;
          const saleNumber = `TRD-${suffix}`;
          const invoiceNumber = await nextDocumentNumber(tx, 'INVOICE', `INV-${suffix}`);

          const allPayments = [
            ...params.input.payments.map((p) => ({
              method: p.method,
              verificationMode:
                p.method === 'CASH'
                  ? ('CASH_DRAWER' as const)
                  : p.method === 'CREDIT' || p.method === 'STORE_CREDIT'
                    ? ('ACCOUNT_LEDGER' as const)
                    : ('MANUAL_EXTERNAL' as const),
              amountMinor: BigInt(p.amountMinor),
              referenceNo: p.referenceNo,
              recordedById: params.user.id,
            })),
            ...(advanceAppliedBig > 0n
              ? [
                  {
                    method: 'STORE_CREDIT' as const,
                    verificationMode: 'ACCOUNT_LEDGER' as const,
                    amountMinor: advanceAppliedBig,
                    referenceNo: `ADV:${params.input.applyAdvanceId}`,
                    recordedById: params.user.id,
                  },
                ]
              : []),
            ...(remainingCreditBig > 0n
              ? [
                  {
                    method: 'CREDIT' as const,
                    verificationMode: 'ACCOUNT_LEDGER' as const,
                    amountMinor: remainingCreditBig,
                    referenceNo: dn.deliveryNumber,
                    recordedById: params.user.id,
                  },
                ]
              : []),
          ];

          const sale = await tx.sale.create({
            data: {
              saleNumber,
              idempotencyKey: params.input.idempotencyKey,
              branchId: order.branchId,
              terminalId: params.input.terminalId,
              registerShiftId: params.input.registerShiftId,
              cashierId: params.user.id,
              customerId: order.customerId,
              status: 'COMPLETED',
              currencyCode: params.tenant.currencyCode,
              grossSubtotalMinor: grandTotalBig,
              netSubtotalMinor: grandTotalBig,
              grandTotalMinor: grandTotalBig,
              paidTotalMinor: explicitPayBig + advanceAppliedBig,
              totalCogsMinor: totalCogsBig,
              notes: `Delivery Note ${dn.deliveryNumber} | Order ${order.orderNumber}${order.customerPoRef ? ` | PO: ${order.customerPoRef}` : ''}`,
              completedAt: new Date(),
              lines: { create: saleLineCreates },
              invoice: { create: { invoiceNumber, isDemo: params.tenant.isDemo } },
              payments: { create: allPayments },
            },
            include: { invoice: true, lines: true, payments: true },
          });

          const cashBig = params.input.payments
            .filter((p) => p.method === 'CASH')
            .reduce((s, p) => s + BigInt(p.amountMinor), 0n);
          if (cashBig > 0n) {
            await tx.registerShiftEntry.create({
              data: {
                registerShiftId: shift.id,
                type: 'CASH_SALE',
                amountMinor: cashBig,
                reason: `Sale ${saleNumber}`,
                referenceId: sale.id,
                createdById: params.user.id,
              },
            });
            await tx.registerShift.update({
              where: { id: shift.id },
              data: { expectedCashMinor: { increment: cashBig } },
            });
          }

          await tx.deliveryNote.update({
            where: { id: dn.id },
            data: { invoicedSaleId: sale.id, status: 'DELIVERED', deliveredAt: new Date() },
          });

          if (order.salesRepId && params.input.commissionRateBps && params.input.commissionRateBps > 0) {
            const commMinor =
              (grandTotalBig * BigInt(params.input.commissionRateBps) + 5000n) / 10000n;
            if (commMinor > 0n) {
              await tx.salesCommission.create({
                data: {
                  saleId: sale.id,
                  staffUserId: order.salesRepId,
                  rateBps: params.input.commissionRateBps,
                  commissionMinor: commMinor,
                  status: 'EARNED',
                },
              });
            }
          }

          await tx.auditEvent.create({
            data: {
              actorUserId: params.user.id,
              action: 'TRADE.DELIVERY_INVOICED_NO_DOUBLE_STOCK',
              entityType: 'Sale',
              entityId: sale.id,
              metadata: {
                deliveryNumber: dn.deliveryNumber,
                invoiceNumber,
                advanceAppliedMinor: Number(advanceAppliedBig),
              },
            },
          });

          return { sale, advanceAppliedMinor: Number(advanceAppliedBig), duplicateStockPrevented: true };
        });

        return serializeSafeJson(result);
      },
    });
  }

  // --- Cheques, Customer Advances & Hardware Warranties ---

  async listCheques(db: TenantPrismaClient, customerId?: string) {
    const items = await db.chequeRecord.findMany({
      where: customerId ? { customerId } : undefined,
      include: { customer: { select: { name: true, phone: true } } },
      orderBy: { chequeDate: 'asc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async recordCheque(params: {
    db: TenantPrismaClient;
    input: RecordChequeInput;
    actorUserId: string;
  }) {
    const rec = await params.db.chequeRecord.create({
      data: {
        customerId: params.input.customerId,
        saleId: params.input.saleId,
        bankName: params.input.bankName,
        chequeNumber: params.input.chequeNumber,
        amountMinor: BigInt(params.input.amountMinor),
        chequeDate: new Date(params.input.chequeDate),
        notes: params.input.notes,
        recordedById: params.actorUserId,
      },
    });
    return serializeSafeJson(rec);
  }

  async updateChequeStatus(
    db: TenantPrismaClient,
    chequeId: string,
    status: 'DEPOSITED' | 'CLEARED' | 'BOUNCED',
    actorUserId: string,
  ) {
    const updated = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM cheque_records WHERE id = ${chequeId} FOR UPDATE`;
      const chq = await tx.chequeRecord.findUnique({ where: { id: chequeId } });
      if (!chq) throw new NotFoundException({ code: 'CHEQUE_NOT_FOUND', message: 'Cheque not found' });
      const allowed = { RECEIVED: ['DEPOSITED', 'CLEARED', 'BOUNCED'], DEPOSITED: ['CLEARED', 'BOUNCED'], CLEARED: ['BOUNCED'], BOUNCED: [] as string[] };
      if (!allowed[chq.status].includes(status)) {
        throw new ConflictException({
          code: 'CHEQUE_STATUS_INVALID',
          message: `A ${chq.status.toLowerCase()} cheque cannot be marked ${status.toLowerCase()}`,
        });
      }
      const next = await tx.chequeRecord.update({ where: { id: chq.id }, data: { status } });
      if (status === 'BOUNCED' && chq.status === 'CLEARED') {
        // The bank reversed the payment, so the customer owes the amount again
        await tx.customer.update({
          where: { id: chq.customerId },
          data: { balanceMinor: { increment: chq.amountMinor } },
        });
      }
      if (status === 'CLEARED') {
        await tx.customer.update({
          where: { id: chq.customerId },
          data: { balanceMinor: { decrement: chq.amountMinor } },
        });
      }
      await tx.auditEvent.create({
        data: {
          actorUserId,
          action: 'TRADE.CHEQUE_STATUS_UPDATED',
          entityType: 'ChequeRecord',
          entityId: chq.id,
          metadata: { chequeNumber: chq.chequeNumber, status },
        },
      });
      return next;
    });
    return serializeSafeJson(updated);
  }

  async listAdvances(db: TenantPrismaClient, customerId?: string) {
    const items = await db.customerAdvance.findMany({
      where: customerId ? { customerId } : undefined,
      include: {
        customer: { select: { name: true } },
        projectAccount: { select: { projectName: true } },
      },
      orderBy: { receivedAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async recordAdvance(params: {
    db: TenantPrismaClient;
    input: RecordCustomerAdvanceInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: `CUSTOMER_ADVANCE:${params.input.customerId}`,
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const receiptNumber = `ADV-${Date.now().toString().slice(-7)}`;
        const adv = await params.db.customerAdvance.create({
          data: {
            receiptNumber,
            idempotencyKey: params.input.idempotencyKey,
            customerId: params.input.customerId,
            projectAccountId: params.input.projectAccountId,
            amountMinor: BigInt(params.input.amountMinor),
            remainingMinor: BigInt(params.input.amountMinor),
            method: params.input.method,
            referenceNo: params.input.referenceNo,
            receivedById: params.actorUserId,
          },
        });
        return serializeSafeJson(adv);
      },
    });
  }

  async listWarranties(db: TenantPrismaClient) {
    const items = await db.warrantyRecord.findMany({
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async createWarranty(params: {
    db: TenantPrismaClient;
    input: CreateWarrantyRecordInput;
    actorUserId: string;
  }) {
    const soldLine = await params.db.saleLine.findFirst({
      where: { saleId: params.input.saleId, variantId: params.input.variantId },
    });
    if (!soldLine) {
      throw new BadRequestException({
        code: 'WARRANTY_ITEM_NOT_SOLD',
        message: 'This item is not on the selected sale',
      });
    }
    const startsAt = new Date();
    const expiresAt = new Date(startsAt);
    expiresAt.setMonth(expiresAt.getMonth() + params.input.durationMonths);
    const warrantyNumber = `WRN-${Date.now().toString().slice(-7)}`;
    const wrn = await params.db.warrantyRecord.create({
      data: {
        warrantyNumber,
        saleId: params.input.saleId,
        variantId: params.input.variantId,
        customerId: params.input.customerId,
        serialOrRef: params.input.serialOrRef,
        startsAt,
        expiresAt,
        claimNotes: params.input.claimNotes,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'TRADE.WARRANTY_ISSUED',
        entityType: 'WarrantyRecord',
        entityId: wrn.id,
        metadata: { warrantyNumber, expiresAt: expiresAt.toISOString() },
      },
    });
    return serializeSafeJson(wrn);
  }

  // --- Project-Wise & Wholesale Customer Profitability Reports ---

  async getTradeProfitabilityReport(db: TenantPrismaClient, branchId: string) {
    const [projects, sales] = await Promise.all([
      db.projectAccount.findMany({
        include: {
          customer: { select: { name: true } },
          salesOrders: { select: { grandTotalMinor: true, status: true } },
        },
      }),
      db.sale.findMany({
        where: { branchId, customerId: { not: null }, status: { in: ['COMPLETED', 'PARTIALLY_RETURNED'] } },
        include: { customer: { select: { id: true, code: true, name: true, balanceMinor: true } } },
      }),
    ]);

    const custMap = new Map<
      string,
      {
        customerId: string;
        code: string;
        name: string;
        invoiceCount: number;
        revenueMinor: bigint;
        cogsMinor: bigint;
        outstandingMinor: bigint;
      }
    >();

    for (const s of sales) {
      if (!s.customer) continue;
      const cur = custMap.get(s.customer.id) ?? {
        customerId: s.customer.id,
        code: s.customer.code,
        name: s.customer.name,
        invoiceCount: 0,
        revenueMinor: 0n,
        cogsMinor: 0n,
        outstandingMinor: s.customer.balanceMinor,
      };
      cur.invoiceCount++;
      cur.revenueMinor += s.netSubtotalMinor;
      cur.cogsMinor += s.totalCogsMinor;
      custMap.set(s.customer.id, cur);
    }

    return serializeSafeJson({
      projects: projects.map((p) => ({
        id: p.id,
        code: p.code,
        projectName: p.projectName,
        contractorName: p.customer.name,
        orderCount: p.salesOrders.length,
        totalOrderedMinor: p.salesOrders.reduce((s, o) => s + o.grandTotalMinor, 0n),
        outstandingBalanceMinor: p.balanceMinor,
      })),
      customerProfitability: Array.from(custMap.values())
        .map((c) => ({
          ...c,
          grossProfitMinor: c.revenueMinor - c.cogsMinor,
        }))
        .sort((a, b) => Number(b.grossProfitMinor - a.grossProfitMinor)),
    });
  }
}
