import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import {
  formatQuantityScaled,
  multiplyMinorByQuantity,
  parseQuantityScaled,
} from '@nexora/money';
import type {
  CreatePurchaseOrderInput,
  CreateSupplierInput,
  ReceiveGrnInput,
  RecordAccountPaymentInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { InventoryService } from '../inventory/inventory.service';

@Injectable()
export class PurchasingService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
  ) {}

  async listSuppliers(db: TenantPrismaClient) {
    const items = await db.supplier.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
    return serializeSafeJson(items);
  }

  async createSupplier(params: {
    db: TenantPrismaClient;
    input: CreateSupplierInput;
    actorUserId: string;
  }) {
    const code = `SUP-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
    const supplier = await params.db.supplier.create({
      data: {
        code,
        name: params.input.name,
        contactName: params.input.contactName,
        phone: params.input.phone,
        email: params.input.email,
        address: params.input.address,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'SUPPLIER.CREATED',
        entityType: 'Supplier',
        entityId: supplier.id,
        metadata: { code, name: supplier.name },
      },
    });
    return serializeSafeJson(supplier);
  }

  async getSupplierStatement(db: TenantPrismaClient, supplierId: string) {
    const supplier = await db.supplier.findUnique({ where: { id: supplierId } });
    if (!supplier) {
      throw new NotFoundException({ code: 'SUPPLIER_NOT_FOUND', message: 'Supplier not found' });
    }
    const [grns, payments] = await Promise.all([
      db.goodsReceipt.findMany({
        where: { supplierId },
        orderBy: { receivedAt: 'asc' },
        take: 250,
      }),
      db.supplierPayment.findMany({
        where: { supplierId },
        orderBy: { paidAt: 'asc' },
        take: 250,
      }),
    ]);

    const rawEntries = [
      ...grns.map((g) => ({
        date: g.receivedAt,
        type: 'GRN' as const,
        reference: g.grnNumber,
        notes: g.supplierInvoiceRef ?? g.notes ?? null,
        debitMinor: g.totalCostMinor,
        creditMinor: 0n,
      })),
      ...payments.map((p) => ({
        date: p.paidAt,
        type: 'PAYMENT' as const,
        reference: p.paymentNumber,
        notes: p.referenceNo ?? p.notes ?? p.method,
        debitMinor: 0n,
        creditMinor: p.amountMinor,
      })),
    ].sort((a, b) => a.date.getTime() - b.date.getTime());

    let running = 0n;
    const entries = rawEntries.map((e) => {
      running += e.debitMinor - e.creditMinor;
      return {
        date: e.date.toISOString(),
        type: e.type,
        reference: e.reference,
        notes: e.notes,
        debitMinor: e.debitMinor,
        creditMinor: e.creditMinor,
        runningBalanceMinor: running,
      };
    });

    return serializeSafeJson({
      supplier,
      totalInvoicedMinor: grns.reduce((s, g) => s + g.totalCostMinor, 0n),
      totalPaidMinor: payments.reduce((s, p) => s + p.amountMinor, 0n),
      currentBalanceMinor: supplier.balanceMinor,
      entries,
    });
  }

  async listPurchaseOrders(db: TenantPrismaClient) {
    const items = await db.purchaseOrder.findMany({
      include: {
        supplier: { select: { code: true, name: true } },
        lines: { include: { variant: { select: { sku: true, name: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(items);
  }

  async createPurchaseOrder(params: {
    db: TenantPrismaClient;
    input: CreatePurchaseOrderInput;
    actorUserId: string;
  }) {
    const supplier = await params.db.supplier.findUnique({
      where: { id: params.input.supplierId },
    });
    if (!supplier) {
      throw new NotFoundException({ code: 'SUPPLIER_NOT_FOUND', message: 'Supplier not found' });
    }
    let total = 0n;
    for (const line of params.input.lines) {
      total += multiplyMinorByQuantity(line.unitCostMinor, line.orderedQtyDecimal);
    }
    const poNumber = `PO-${Date.now().toString().slice(-7)}-${Math.floor(Math.random() * 90 + 10)}`;
    const po = await params.db.purchaseOrder.create({
      data: {
        poNumber,
        supplierId: supplier.id,
        status: 'DRAFT',
        totalMinor: total,
        notes: params.input.notes,
        createdById: params.actorUserId,
        lines: {
          create: params.input.lines.map((l) => ({
            variantId: l.variantId,
            orderedQty: l.orderedQtyDecimal,
            unitCostMinor: BigInt(l.unitCostMinor),
          })),
        },
      },
      include: { lines: true, supplier: { select: { name: true } } },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'PURCHASING.PO_CREATED',
        entityType: 'PurchaseOrder',
        entityId: po.id,
        metadata: { poNumber, totalMinor: Number(total) },
      },
    });
    return serializeSafeJson(po);
  }

  async approvePurchaseOrder(db: TenantPrismaClient, poId: string, actorUserId: string) {
    const po = await db.purchaseOrder.findUnique({ where: { id: poId } });
    if (!po || po.status !== 'DRAFT') {
      throw new BadRequestException({
        code: 'PO_NOT_DRAFT',
        message: 'Only DRAFT purchase orders can be approved',
      });
    }
    const approved = await db.purchaseOrder.update({
      where: { id: po.id },
      data: { status: 'APPROVED', approvedById: actorUserId, approvedAt: new Date() },
    });
    await db.auditEvent.create({
      data: {
        actorUserId,
        action: 'PURCHASING.PO_APPROVED',
        entityType: 'PurchaseOrder',
        entityId: po.id,
        metadata: { poNumber: po.poNumber },
      },
    });
    return serializeSafeJson(approved);
  }

  async recordSupplierPayment(params: {
    db: TenantPrismaClient;
    supplierId: string;
    input: RecordAccountPaymentInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: `SUPPLIER_PAYMENT:${params.supplierId}`,
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const supplier = await params.db.supplier.findUnique({ where: { id: params.supplierId } });
        if (!supplier) {
          throw new NotFoundException({ code: 'SUPPLIER_NOT_FOUND', message: 'Supplier not found' });
        }
        const paymentNumber = `SPAY-${Date.now().toString().slice(-7)}`;
        const created = await params.db.$transaction(async (tx) => {
          const pay = await tx.supplierPayment.create({
            data: {
              paymentNumber,
              idempotencyKey: params.input.idempotencyKey,
              supplierId: supplier.id,
              amountMinor: BigInt(params.input.amountMinor),
              method: params.input.method,
              referenceNo: params.input.referenceNo,
              notes: params.input.notes,
              paidById: params.actorUserId,
            },
          });
          await tx.supplier.update({
            where: { id: supplier.id },
            data: { balanceMinor: { decrement: BigInt(params.input.amountMinor) } },
          });
          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'SUPPLIER.PAYMENT_RECORDED',
              entityType: 'SupplierPayment',
              entityId: pay.id,
              metadata: { supplierId: supplier.id, amountMinor: params.input.amountMinor },
            },
          });
          return pay;
        });
        return serializeSafeJson(created);
      },
    });
  }

  async listGoodsReceipts(
    db: TenantPrismaClient,
    branchIds: string[],
    page: number,
    pageSize: number,
  ) {
    const where = { warehouse: { branchId: { in: branchIds } } };
    const [total, items] = await Promise.all([
      db.goodsReceipt.count({ where }),
      db.goodsReceipt.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          supplier: { select: { code: true, name: true } },
          warehouse: { select: { code: true, name: true } },
          lines: { include: { variant: { select: { sku: true, name: true } } } },
        },
        orderBy: { receivedAt: 'desc' },
      }),
    ]);
    return serializeSafeJson({
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  }

  /**
   * Idempotent Goods Received Note (GRN): guarantees duplicate retries NEVER add stock twice.
   * Updates weighted-average cost and creates auditable stock ledger rows atomically.
   */
  async receiveGoods(params: {
    db: TenantPrismaClient;
    input: ReceiveGrnInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: 'PURCHASING_GRN',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const supplier = await params.db.supplier.findUnique({
          where: { id: params.input.supplierId },
        });
        if (!supplier) {
          throw new NotFoundException({ code: 'SUPPLIER_NOT_FOUND', message: 'Supplier not found' });
        }

        let totalCost = 0n;
        for (const line of params.input.lines) {
          totalCost += multiplyMinorByQuantity(line.unitCostMinor, line.quantityDecimal);
        }

        const grnNumber = `GRN-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;

        const grn = await params.db.$transaction(async (tx) => {
          const created = await tx.goodsReceipt.create({
            data: {
              grnNumber,
              idempotencyKey: params.input.idempotencyKey,
              supplierId: params.input.supplierId,
              warehouseId: params.input.warehouseId,
              purchaseOrderId: params.input.purchaseOrderId,
              supplierInvoiceRef: params.input.supplierInvoiceRef,
              totalCostMinor: totalCost,
              notes: params.input.notes,
              receivedById: params.actorUserId,
              lines: {
                create: params.input.lines.map((line) => ({
                  variantId: line.variantId,
                  quantity: line.quantityDecimal,
                  unitCostMinor: BigInt(line.unitCostMinor),
                  batchNumber: line.batchNumber,
                  expiryDate: line.expiryDate ? new Date(line.expiryDate) : null,
                })),
              },
            },
            include: { lines: true },
          });

          for (const line of params.input.lines) {
            await this.inventoryService.applyStockDeltaTx({
              tx,
              warehouseId: params.input.warehouseId,
              variantId: line.variantId,
              quantityDeltaDecimal: line.quantityDecimal,
              movementType: 'GRN',
              unitCostMinor: line.unitCostMinor,
              allowNegativeStock: false,
              referenceType: 'GoodsReceipt',
              referenceId: created.id,
              notes: `Received via ${grnNumber}`,
              actorUserId: params.actorUserId,
            });

            if (line.batchNumber) {
              await tx.inventoryBatch.upsert({
                where: {
                  warehouseId_variantId_batchNumber: {
                    warehouseId: params.input.warehouseId,
                    variantId: line.variantId,
                    batchNumber: line.batchNumber,
                  },
                },
                create: {
                  warehouseId: params.input.warehouseId,
                  variantId: line.variantId,
                  batchNumber: line.batchNumber,
                  expiryDate: line.expiryDate ? new Date(line.expiryDate) : null,
                  quantityOnHand: line.quantityDecimal,
                  unitCostMinor: BigInt(line.unitCostMinor),
                },
                update: {
                  quantityOnHand: { increment: Number(line.quantityDecimal) },
                },
              });
            }
          }

          await tx.supplier.update({
            where: { id: supplier.id },
            data: { balanceMinor: { increment: totalCost } },
          });

          // Track partial vs full Purchase Order receipt progress
          if (params.input.purchaseOrderId) {
            const po = await tx.purchaseOrder.findUnique({
              where: { id: params.input.purchaseOrderId },
              include: { lines: true },
            });
            if (po) {
              for (const recLine of params.input.lines) {
                const matchingPoLine = po.lines.find((pl) => pl.variantId === recLine.variantId);
                if (matchingPoLine) {
                  const nextReceived =
                    parseQuantityScaled(matchingPoLine.receivedQty.toString()) +
                    parseQuantityScaled(recLine.quantityDecimal);
                  await tx.purchaseOrderLine.update({
                    where: { id: matchingPoLine.id },
                    data: { receivedQty: formatQuantityScaled(nextReceived) },
                  });
                }
              }
              const refreshedLines = await tx.purchaseOrderLine.findMany({
                where: { purchaseOrderId: po.id },
              });
              const allDone = refreshedLines.every(
                (l) =>
                  parseQuantityScaled(l.receivedQty.toString()) >=
                  parseQuantityScaled(l.orderedQty.toString()),
              );
              await tx.purchaseOrder.update({
                where: { id: po.id },
                data: { status: allDone ? 'RECEIVED' : 'PARTIALLY_RECEIVED' },
              });
            }
          }

          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'PURCHASING.GRN_RECEIVED',
              entityType: 'GoodsReceipt',
              entityId: created.id,
              metadata: { grnNumber, totalCostMinor: Number(totalCost) },
            },
          });

          return created;
        });

        return serializeSafeJson(grn);
      },
    });
  }
}
