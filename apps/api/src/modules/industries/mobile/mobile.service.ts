import { requirePaymentMethods } from '../../branches/payment-policy';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { multiplyMinorByQuantity, parseQuantityScaled } from '@nexora/money';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { escapeHtml, formatSriLankaDate } from '@nexora/utilities';
import type {
  ConsumeRepairPartInput,
  CreateRepairJobCardInput,
  CreateTradeInInput,
  ReceiveSerialisedDeviceInput,
  RecordInstallmentPaymentInput,
  SellSerialisedDeviceInput,
  UpdateRepairJobCardInput,
  WarrantyClaimInput,
} from '@nexora/validation';
import { nextDocumentNumber } from '../../../common/documents/document-number';
import { serializeSafeJson } from '../../../common/filters/global-exception.filter';
import { applyScheduledPrices } from '../../../common/pricing/scheduled-price';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { InventoryService } from '../../inventory/inventory.service';

const PASSCODE_POLICY_REGEX =
  /\b(?:passcode|password|unlock\s*pin|screen\s*pin|pin\s*code|pattern\s*lock|lock\s*code)\b\s*[:=\-#]?\s*[a-z0-9]{3,}/i;

/**
 * Product 06 — Mobile & Electronics POS Service.
 * Guarantees strict single-sale serial/IMEI concurrency locking (SELECT ... FOR UPDATE + DB unique constraints),
 * prohibits plaintext device unlock passcodes in repair notes, and tracks warranties, trade-ins,
 * installment plans, and repair parts/profitability.
 */
@Injectable()
export class MobileService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
  ) {}

  private assertNoPlaintextPasscode(value: string | undefined | null, fieldLabel: string): void {
    if (!value) return;
    if (PASSCODE_POLICY_REGEX.test(value)) {
      throw new BadRequestException({
        code: 'PLAINTEXT_PASSCODE_PROHIBITED',
        message: `${fieldLabel} must never contain customer device unlock passcodes, PINs, or passwords.`,
      });
    }
  }

  async listSerials(
    db: TenantPrismaClient,
    filters: { search?: string; status?: string; warehouseId?: string },
  ) {
    const search = filters.search?.trim();
    return db.inventorySerial.findMany({
      where: {
        status: filters.status || undefined,
        warehouseId: filters.warehouseId || undefined,
        ...(search
          ? {
              OR: [
                { serialNumber: { contains: search, mode: 'insensitive' } },
                { imeiTwo: { contains: search, mode: 'insensitive' } },
                { variant: { name: { contains: search, mode: 'insensitive' } } },
                { variant: { sku: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        variant: {
          include: {
            product: { include: { brand: true, category: true } },
          },
        },
        warehouse: { select: { id: true, name: true, code: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async getDeviceHistory(db: TenantPrismaClient, serialOrImei: string) {
    const query = serialOrImei.trim();
    const serial = await db.inventorySerial.findFirst({
      where: {
        OR: [{ serialNumber: query }, { imeiTwo: query }],
      },
      include: {
        variant: { include: { product: { include: { brand: true } } } },
        warehouse: true,
      },
    });
    const warranties = await db.warrantyRecord.findMany({
      where: { serialOrRef: query },
      orderBy: { createdAt: 'desc' },
    });
    const repairs = await db.repairJobCard.findMany({
      where: { serialOrImei: query },
      include: { parts: true },
      orderBy: { createdAt: 'desc' },
    });
    const tradeIns = await db.tradeInRecord.findMany({
      where: { serialOrImei: query },
      orderBy: { createdAt: 'desc' },
    });
    return { serial, warranties, repairs, tradeIns };
  }

  async receiveSerialisedDevice(params: {
    db: TenantPrismaClient;
    input: ReceiveSerialisedDeviceInput;
    actorUserId: string;
  }) {
    this.assertNoPlaintextPasscode(params.input.notes, 'Device notes');
    const primary = params.input.serialNumber.trim();
    const secondary = params.input.imeiTwo?.trim() || undefined;
    if (secondary && secondary === primary) {
      throw new BadRequestException({
        code: 'DUPLICATE_DUAL_IMEI',
        message: 'Primary IMEI/Serial and secondary IMEI-2 cannot be identical.',
      });
    }

    return this.idempotency.execute({
      db: params.db,
      scope: 'MOBILE_RECEIVE_SERIAL',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const result = await params.db.$transaction(async (tx) => {
          const variant = await tx.productVariant.findUnique({
            where: { id: params.input.variantId },
            include: { product: true },
          });
          if (!variant) {
            throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Device variant not found' });
          }

          const existing = await tx.inventorySerial.findFirst({
            where: {
              OR: [
                { serialNumber: primary },
                { imeiTwo: primary },
                ...(secondary ? [{ serialNumber: secondary }, { imeiTwo: secondary }] : []),
              ],
            },
          });
          if (existing) {
            throw new ConflictException({
              code: 'DUPLICATE_SERIAL_OR_IMEI',
              message: `Serial / IMEI ${primary}${secondary ? ` or ${secondary}` : ''} is already registered in inventory.`,
            });
          }

          if (!variant.product.trackSerials) {
            await tx.product.update({
              where: { id: variant.productId },
              data: { trackSerials: true },
            });
          }

          const serial = await tx.inventorySerial.create({
            data: {
              warehouseId: params.input.warehouseId,
              variantId: params.input.variantId,
              serialNumber: primary,
              imeiTwo: secondary,
              condition: params.input.condition,
              supplierId: params.input.supplierId,
              purchaseCostMinor: BigInt(params.input.purchaseCostMinor),
              status: 'IN_STOCK',
              notes: params.input.notes,
            },
            include: { variant: true, warehouse: true },
          });

          await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: params.input.variantId,
            quantityDeltaDecimal: '1',
            movementType: 'GRN',
            unitCostMinor: params.input.purchaseCostMinor,
            allowNegativeStock: false,
            referenceType: 'InventorySerial',
            referenceId: serial.id,
            notes: `Serialised device intake: ${primary}`,
            actorUserId: params.actorUserId,
          });

          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'MOBILE.SERIAL_RECEIVED',
              entityType: 'InventorySerial',
              entityId: serial.id,
              metadata: {
                serialNumber: primary,
                imeiTwo: secondary ?? null,
                condition: params.input.condition,
                purchaseCostMinor: params.input.purchaseCostMinor,
              },
            },
          });

          return serial;
        });

        return serializeSafeJson(result);
      },
    });
  }

  async setSerialReservation(params: {
    db: TenantPrismaClient;
    serialId: string;
    reserve: boolean;
    customerId?: string;
    actorUserId: string;
  }) {
    return params.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT id, status FROM inventory_serials WHERE id = ${params.serialId} FOR UPDATE
      `;
      const row = locked[0];
      if (!row) {
        throw new NotFoundException({ code: 'SERIAL_NOT_FOUND', message: 'Device serial not found' });
      }
      if (params.reserve && row.status !== 'IN_STOCK') {
        throw new ConflictException({
          code: 'SERIAL_NOT_AVAILABLE',
          message: `Cannot reserve device in status ${row.status}`,
        });
      }
      if (!params.reserve && row.status !== 'RESERVED') {
        throw new ConflictException({
          code: 'SERIAL_NOT_RESERVED',
          message: `Device is not currently reserved (status: ${row.status})`,
        });
      }
      const updated = await tx.inventorySerial.update({
        where: { id: params.serialId },
        data: {
          status: params.reserve ? 'RESERVED' : 'IN_STOCK',
          customerId: params.reserve ? (params.customerId ?? null) : null,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: params.reserve ? 'MOBILE.SERIAL_RESERVED' : 'MOBILE.SERIAL_RELEASED',
          entityType: 'InventorySerial',
          entityId: updated.id,
          metadata: { status: updated.status },
        },
      });
      return updated;
    });
  }

  /**
   * Concurrency-hardened serialised device sale.
   * Uses row-level `SELECT ... FOR UPDATE` on `inventory_serials` so two cashiers
   * attempting to sell the same IMEI simultaneously can NEVER succeed twice.
   */
  async sellSerialisedDevice(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    input: SellSerialisedDeviceInput;
  }) {
    this.assertNoPlaintextPasscode(params.input.notes, 'Sale notes');

    return this.idempotency.execute({
      db: params.db,
      scope: 'MOBILE_SELL_SERIAL',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const result = await params.db.$transaction(async (tx) => {
          await requirePaymentMethods(tx, params.input.branchId, params.input.payments);
          const lockedRows = await tx.$queryRaw<
            Array<{
              id: string;
              status: string;
              warehouseId: string;
              variantId: string;
              serialNumber: string;
              purchaseCostMinor: bigint;
            }>
          >`
            SELECT id, status, "warehouseId", "variantId", "serialNumber", "purchaseCostMinor"
            FROM inventory_serials
            WHERE id = ${params.input.serialId}
            FOR UPDATE
          `;
          const serialRow = lockedRows[0];
          if (!serialRow) {
            throw new NotFoundException({
              code: 'SERIAL_NOT_FOUND',
              message: 'Serialised device not found',
            });
          }
          if (serialRow.status !== 'IN_STOCK' && serialRow.status !== 'RESERVED') {
            throw new ConflictException({
              code: 'SERIAL_ALREADY_SOLD',
              message: `Serial ${serialRow.serialNumber} cannot be sold (current status: ${serialRow.status}).`,
            });
          }
          if (serialRow.warehouseId !== params.input.warehouseId) {
            throw new BadRequestException({
              code: 'WAREHOUSE_MISMATCH',
              message: 'Serialised device does not belong to the selected warehouse.',
            });
          }

          const shift = await tx.registerShift.findUnique({
            where: { id: params.input.registerShiftId },
          });
          if (!shift || shift.status !== 'OPEN') {
            throw new ConflictException({
              code: 'SHIFT_NOT_OPEN',
              message: 'An open cash register shift is required to sell a serialised device.',
            });
          }

          const [variant] = await applyScheduledPrices(
            tx,
            { branchId: params.input.branchId },
            await tx.productVariant.findMany({
              where: { id: serialRow.variantId },
              include: { product: { include: { taxRule: true } } },
            }),
          );
          if (!variant) {
            throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Variant not found' });
          }

          const settings = await tx.tenantSettings.findFirst();
          const unitPriceMinor =
            params.input.overrideSellingPriceMinor ?? Number(variant.sellingPriceMinor);
          const taxRateBps = variant.product.taxRule?.rateBps ?? 0;
          const taxMinor = Math.round((unitPriceMinor * taxRateBps) / 10000);
          const grandTotalMinor = unitPriceMinor + taxMinor;

          const totalPaidMinor = params.input.payments.reduce((acc, p) => acc + p.amountMinor, 0);
          const installmentCfg = params.input.createInstallmentPlan;
          if (installmentCfg) {
            if (!params.input.customerId) {
              throw new BadRequestException({
                code: 'CUSTOMER_REQUIRED_FOR_INSTALLMENT',
                message: 'A customer profile is required for an installment plan.',
              });
            }
            if (installmentCfg.downPaymentMinor > grandTotalMinor) {
              throw new BadRequestException({
                code: 'INVALID_DOWN_PAYMENT',
                message: 'Down payment cannot exceed device total.',
              });
            }
          } else if (totalPaidMinor < grandTotalMinor) {
            throw new BadRequestException({
              code: 'INSUFFICIENT_PAYMENT',
              message: `Payment total (${totalPaidMinor}) is less than grand total (${grandTotalMinor}).`,
            });
          }

          const changeMinor = Math.max(0, totalPaidMinor - grandTotalMinor);
          const seq = Date.now().toString(36).toUpperCase();
          const saleNumber = `MOB-${seq}`;
          const invoiceNumber = await nextDocumentNumber(
            tx,
            'INVOICE',
            `${settings?.invoicePrefix ?? 'INV'}-MOB-${seq}`,
          );

          // Strictly forbid negative inventory for uniquely serialised devices!
          await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: serialRow.variantId,
            quantityDeltaDecimal: '-1',
            movementType: 'SALE',
            allowNegativeStock: false,
            referenceType: 'Sale',
            referenceId: saleNumber,
            notes: `Serialised device sale: ${serialRow.serialNumber}`,
            actorUserId: params.user.id,
          });

          const sale = await tx.sale.create({
            data: {
              saleNumber,
              idempotencyKey: params.input.idempotencyKey,
              branchId: params.input.branchId,
              terminalId: params.input.terminalId,
              registerShiftId: params.input.registerShiftId,
              cashierId: params.user.id,
              customerId: params.input.customerId,
              status: 'COMPLETED',
              currencyCode: params.tenant.currencyCode,
              grossSubtotalMinor: BigInt(unitPriceMinor),
              totalDiscountMinor: 0n,
              netSubtotalMinor: BigInt(unitPriceMinor),
              serviceChargeMinor: 0n,
              taxTotalMinor: BigInt(taxMinor),
              roundingAdjustmentMinor: 0n,
              grandTotalMinor: BigInt(grandTotalMinor),
              paidTotalMinor: BigInt(totalPaidMinor),
              changeMinor: BigInt(changeMinor),
              totalCogsMinor: serialRow.purchaseCostMinor,
              notes: params.input.notes ?? `IMEI/Serial: ${serialRow.serialNumber}`,
              completedAt: new Date(),
              lines: {
                create: [
                  {
                    variantId: variant.id,
                    itemNameSnapshot: `${variant.name} [${serialRow.serialNumber}]`,
                    skuSnapshot: variant.sku,
                    quantity: '1',
                    unitPriceMinor: BigInt(unitPriceMinor),
                    unitCostMinor: serialRow.purchaseCostMinor,
                    lineDiscountMinor: 0n,
                    taxRateBpsSnapshot: taxRateBps,
                    taxMinor: BigInt(taxMinor),
                    lineTotalMinor: BigInt(grandTotalMinor),
                  },
                ],
              },
              invoice: {
                create: { invoiceNumber, isDemo: params.tenant.isDemo },
              },
              payments: {
                create: params.input.payments.map((p) => ({
                  method: p.method,
                  verificationMode:
                    p.method === 'CASH'
                      ? 'CASH_DRAWER'
                      : p.method === 'CREDIT' || p.method === 'STORE_CREDIT'
                        ? 'ACCOUNT_LEDGER'
                        : 'MANUAL_EXTERNAL',
                  amountMinor: BigInt(p.amountMinor),
                  tenderedMinor: p.tenderedMinor !== undefined ? BigInt(p.tenderedMinor) : null,
                  referenceNo: p.referenceNo,
                  recordedById: params.user.id,
                })),
              },
            },
            include: { lines: true, invoice: true, payments: true },
          });

          const firstLine = sale.lines[0]!;
          const updatedSerial = await tx.inventorySerial.update({
            where: { id: serialRow.id },
            data: {
              status: 'SOLD',
              saleLineId: firstLine.id,
              customerId: params.input.customerId ?? null,
              soldAt: new Date(),
            },
          });

          const cashPaidMinor = params.input.payments
            .filter((p) => p.method === 'CASH')
            .reduce((acc, p) => acc + p.amountMinor, 0);
          const cashNetMinor = Math.max(0, cashPaidMinor - changeMinor);
          if (cashNetMinor > 0) {
            await tx.registerShiftEntry.create({
              data: {
                registerShiftId: shift.id,
                type: 'CASH_SALE',
                amountMinor: BigInt(cashNetMinor),
                reason: `Serialised Sale ${saleNumber}`,
                referenceId: sale.id,
                createdById: params.user.id,
              },
            });
            await tx.registerShift.update({
              where: { id: shift.id },
              data: { expectedCashMinor: { increment: BigInt(cashNetMinor) } },
            });
          }

          let warranty = null;
          if (params.input.warrantyMonths > 0) {
            const startsAt = new Date();
            const expiresAt = new Date(startsAt);
            expiresAt.setMonth(expiresAt.getMonth() + params.input.warrantyMonths);
            warranty = await tx.warrantyRecord.create({
              data: {
                warrantyNumber: `WRN-${seq}`,
                saleId: sale.id,
                variantId: variant.id,
                customerId: params.input.customerId,
                serialOrRef: serialRow.serialNumber,
                startsAt,
                expiresAt,
                status: 'ACTIVE',
              },
            });
          }

          let installmentPlan = null;
          if (installmentCfg && params.input.customerId) {
            const balanceDue = Math.max(0, grandTotalMinor - totalPaidMinor);
            installmentPlan = await tx.installmentPlan.create({
              data: {
                planNumber: `INS-${seq}`,
                saleId: sale.id,
                customerId: params.input.customerId,
                totalMinor: BigInt(grandTotalMinor),
                downPaymentMinor: BigInt(installmentCfg.downPaymentMinor),
                paidMinor: BigInt(totalPaidMinor),
                installmentCount: installmentCfg.installmentCount,
                nextDueDate: new Date(installmentCfg.nextDueDate),
                status: balanceDue === 0 ? 'PAID' : 'ACTIVE',
              },
            });
            if (balanceDue > 0) {
              await tx.customer.update({
                where: { id: params.input.customerId },
                data: { balanceMinor: { increment: BigInt(balanceDue) } },
              });
            }
          }

          await tx.auditEvent.create({
            data: {
              actorUserId: params.user.id,
              action: 'MOBILE.SERIAL_SOLD',
              entityType: 'Sale',
              entityId: sale.id,
              metadata: {
                serialId: serialRow.id,
                serialNumber: serialRow.serialNumber,
                grandTotalMinor,
                warrantyNumber: warranty?.warrantyNumber ?? null,
              },
            },
          });

          return { sale, serial: updatedSerial, warranty, installmentPlan };
        });

        return serializeSafeJson(result);
      },
    });
  }

  async listWarranties(db: TenantPrismaClient, branchIds: readonly string[], search?: string) {
    if (!branchIds.length) return [];
    const q = search?.trim() ?? '';
    return db.$queryRaw<Array<{id:string;warrantyNumber:string;serialOrRef:string|null;startsAt:Date;expiresAt:Date;status:string}>>`
      SELECT w.id, w."warrantyNumber", w."serialOrRef", w."startsAt", w."expiresAt", w.status
      FROM warranty_records w JOIN sales s ON s.id=w."saleId"
      WHERE s."branchId" = ANY(${[...branchIds]}::text[])
      AND (strpos(lower(w."warrantyNumber"), lower(${q})) > 0 OR strpos(lower(w."serialOrRef"), lower(${q})) > 0)
      ORDER BY w."createdAt" DESC LIMIT 100
    `;
  }

  async processWarrantyClaim(params: {
    db: TenantPrismaClient;
    warrantyId: string;
    input: WarrantyClaimInput;
    branchIds: readonly string[];
    actorUserId: string;
  }) {
    this.assertNoPlaintextPasscode(params.input.claimNotes, 'Warranty claim notes');

    return params.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM warranty_records WHERE id=${params.warrantyId} FOR UPDATE`;
      const warranty = await tx.warrantyRecord.findUnique({ where: { id: params.warrantyId } });
      if (!warranty) {
        throw new NotFoundException({ code: 'WARRANTY_NOT_FOUND', message: 'Warranty record not found' });
      }
      const sale=await tx.sale.findFirst({where:{id:warranty.saleId,branchId:{in:[...params.branchIds]}}, select:{branchId:true,status:true}});
      if(!sale) throw new NotFoundException('Warranty not found');
      if(sale.status!=='COMPLETED') throw new ConflictException('Sale no longer eligible');
      if(params.input.status==='EXPIRED'||Boolean(params.input.replacementSerialId)!==(params.input.status==='REPLACED'))
        throw new BadRequestException('Select claim or provide a replacement serial');
      if (warranty.status !== 'ACTIVE' && !(warranty.status==='CLAIMED' && params.input.status==='REPLACED')) {
        throw new ConflictException({
          code: 'WARRANTY_NOT_ELIGIBLE',
          message: `Warranty is in status ${warranty.status}`,
        });
      }
      if (warranty.expiresAt.getTime() < Date.now()) {
        throw new ConflictException({
          code: 'WARRANTY_EXPIRED',
          message: 'Warranty period has expired.',
        });
      }

      if (params.input.status === 'REPLACED' && params.input.replacementSerialId) {
        const locked = await tx.$queryRaw<
          Array<{ id: string; status: string; warehouseId: string; variantId: string; serialNumber: string }>
        >`
          SELECT id, status, "warehouseId", "variantId", "serialNumber"
          FROM inventory_serials
          WHERE id = ${params.input.replacementSerialId}
          FOR UPDATE
        `;
        const rep = locked[0];
        if (!rep || rep.status !== 'IN_STOCK') {
          throw new ConflictException({
            code: 'REPLACEMENT_UNAVAILABLE',
            message: 'Replacement serialised device is not IN_STOCK.',
          });
        }
        if(rep.variantId!==warranty.variantId || !(await tx.warehouse.findFirst({where:{id:rep.warehouseId,branchId:sale.branchId}})))
          throw new ConflictException('Replacement must match the sold variant and branch');
        await tx.inventorySerial.update({
          where: { id: rep.id },
          data: { status: 'SOLD', customerId: warranty.customerId, soldAt: new Date() },
        });
        await this.inventoryService.applyStockDeltaTx({
          tx,
          warehouseId: rep.warehouseId,
          variantId: rep.variantId,
          quantityDeltaDecimal: '-1',
          movementType: 'ADJUSTMENT',
          allowNegativeStock: false,
          referenceType: 'WarrantyReplacement',
          referenceId: warranty.warrantyNumber,
          notes: `Warranty replacement device ${rep.serialNumber}`,
          actorUserId: params.actorUserId,
        });
      }

      const updated = await tx.warrantyRecord.update({
        where: { id: warranty.id },
        data: {
          status: params.input.status,
          claimNotes: params.input.claimNotes,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'MOBILE.WARRANTY_CLAIM_PROCESSED',
          entityType: 'WarrantyRecord',
          entityId: warranty.id,
          metadata: { status: params.input.status, replacementSerialId: params.input.replacementSerialId ?? null },
        },
      });
      return updated;
    });
  }

  async renderWarrantyCertificateHtml(db: TenantPrismaClient, warrantyId: string, isDemo: boolean, branchIds: readonly string[]) {
    const warranty = await db.warrantyRecord.findUnique({ where: { id: warrantyId } });
    if (!warranty || !(await db.sale.findFirst({where:{id:warranty.saleId,branchId:{in:[...branchIds]}},select:{id:true}}))) {
      throw new NotFoundException({ code: 'WARRANTY_NOT_FOUND', message: 'Warranty not found' });
    }
    const [settings, variant, customer] = await Promise.all([
      db.tenantSettings.findFirst(),
      db.productVariant.findUnique({ where: { id: warranty.variantId } }),
      warranty.customerId ? db.customer.findUnique({ where: { id: warranty.customerId } }) : null,
    ]);

    const biz = escapeHtml(settings?.businessName ?? 'Nexora Mobile POS');
    const demoBanner = isDemo
      ? '<p style="color:#b45309;font-weight:700;border:1px solid #f59e0b;padding:4px 8px;">DEMONSTRATION WARRANTY CERTIFICATE — NOT VALID FOR COMMERCIAL CLAIM</p>'
      : '';

    const html = `<!doctype html>
<html><head><meta charset="utf-8"/><title>Warranty ${escapeHtml(warranty.warrantyNumber)}</title>
<style>body{font-family:Arial,sans-serif;max-width:680px;margin:24px auto;color:#0f172a;font-size:13px;}
.card{border:1px solid #cbd5e1;padding:20px;}table{width:100%;border-collapse:collapse;margin-top:12px;}
th,td{border:1px solid #e2e8f0;padding:8px;text-align:left;}th{background:#f8fafc;width:36%;}</style></head>
<body><div class="card">
<h2>${biz} — Warranty Certificate</h2>
${demoBanner}
<table>
<tr><th>Warranty No.</th><td>${escapeHtml(warranty.warrantyNumber)}</td></tr>
<tr><th>Device / SKU</th><td>${escapeHtml(variant?.name ?? warranty.variantId)} (${escapeHtml(variant?.sku ?? '')})</td></tr>
<tr><th>IMEI / Serial No.</th><td>${escapeHtml(warranty.serialOrRef ?? 'N/A')}</td></tr>
<tr><th>Customer</th><td>${escapeHtml(customer?.name ?? 'Walk-in Customer')}</td></tr>
<tr><th>Valid From</th><td>${escapeHtml(formatSriLankaDate(warranty.startsAt))}</td></tr>
<tr><th>Valid Until</th><td>${escapeHtml(formatSriLankaDate(warranty.expiresAt))}</td></tr>
<tr><th>Status</th><td>${escapeHtml(warranty.status)}</td></tr>
</table>
</div></body></html>`;
    return { warrantyNumber: warranty.warrantyNumber, html };
  }

  async createTradeIn(params: {
    db: TenantPrismaClient;
    input: CreateTradeInInput;
    actorUserId: string;
  }) {
    this.assertNoPlaintextPasscode(params.input.notes, 'Trade-in notes');
    const rec = await params.db.tradeInRecord.create({
      data: {
        tradeInNumber: `TRD-${Date.now().toString(36).toUpperCase()}`,
        branchId: params.input.branchId,
        warehouseId: params.input.warehouseId,
        customerId: params.input.customerId,
        deviceBrand: params.input.deviceBrand,
        deviceModel: params.input.deviceModel,
        serialOrImei: params.input.serialOrImei,
        condition: params.input.condition,
        appraisedValueMinor: BigInt(params.input.appraisedValueMinor),
        appliedSaleId: params.input.appliedSaleId,
        notes: params.input.notes,
        createdById: params.actorUserId,
      },
    });
    await params.db.customer.update({
      where: { id: params.input.customerId },
      data: { storeCreditMinor: { increment: BigInt(params.input.appraisedValueMinor) } },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'MOBILE.TRADE_IN_RECORDED',
        entityType: 'TradeInRecord',
        entityId: rec.id,
        metadata: { appraisedValueMinor: params.input.appraisedValueMinor },
      },
    });
    return rec;
  }

  async listTradeIns(db: TenantPrismaClient, branchId?: string) {
    return db.tradeInRecord.findMany({
      where: { branchId: branchId || undefined },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async listInstallmentPlans(db: TenantPrismaClient, customerId?: string) {
    return db.installmentPlan.findMany({
      where: { customerId: customerId || undefined },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async recordInstallmentPayment(params: {
    db: TenantPrismaClient;
    planId: string;
    input: RecordInstallmentPaymentInput;
    actorUserId: string;
  }) {
    return params.db.$transaction(async (tx) => {
      const plan = await tx.installmentPlan.findUnique({ where: { id: params.planId } });
      if (!plan) {
        throw new NotFoundException({ code: 'INSTALLMENT_NOT_FOUND', message: 'Installment plan not found' });
      }
      const remaining = plan.totalMinor - plan.paidMinor;
      if (BigInt(params.input.amountMinor) > remaining) {
        throw new BadRequestException({
          code: 'INSTALLMENT_OVERPAYMENT',
          message: `Payment exceeds remaining installment balance (${remaining.toString()} minor units).`,
        });
      }
      const nextPaid = plan.paidMinor + BigInt(params.input.amountMinor);
      const updated = await tx.installmentPlan.update({
        where: { id: plan.id },
        data: {
          paidMinor: nextPaid,
          status: nextPaid >= plan.totalMinor ? 'PAID' : 'ACTIVE',
          nextDueDate: params.input.nextDueDate ? new Date(params.input.nextDueDate) : plan.nextDueDate,
        },
      });
      await tx.customer.update({
        where: { id: plan.customerId },
        data: { balanceMinor: { decrement: BigInt(params.input.amountMinor) } },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'MOBILE.INSTALLMENT_PAID',
          entityType: 'InstallmentPlan',
          entityId: plan.id,
          metadata: { amountMinor: params.input.amountMinor, status: updated.status },
        },
      });
      return updated;
    });
  }

  async listRepairJobCards(db: TenantPrismaClient, branchId?: string, status?: string) {
    return db.repairJobCard.findMany({
      where: {
        branchId: branchId || undefined,
        status: (status as never) || undefined,
      },
      include: { parts: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createRepairJobCard(params: {
    db: TenantPrismaClient;
    input: CreateRepairJobCardInput;
    actorUserId: string;
  }) {
    this.assertNoPlaintextPasscode(params.input.conditionAtIntake, 'Device intake condition');
    this.assertNoPlaintextPasscode(params.input.reportedProblem, 'Reported problem');

    const job = await params.db.repairJobCard.create({
      data: {
        jobNumber: `REP-${Date.now().toString(36).toUpperCase()}`,
        branchId: params.input.branchId,
        warehouseId: params.input.warehouseId,
        customerId: params.input.customerId,
        deviceBrand: params.input.deviceBrand,
        deviceModel: params.input.deviceModel,
        serialOrImei: params.input.serialOrImei,
        conditionAtIntake: params.input.conditionAtIntake,
        reportedProblem: params.input.reportedProblem,
        technicianId: params.input.technicianId,
        advanceDepositMinor: BigInt(params.input.advanceDepositMinor),
        paidTotalMinor: BigInt(params.input.advanceDepositMinor),
        status: 'RECEIVED',
        createdById: params.actorUserId,
      },
      include: { parts: true },
    });

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'MOBILE.REPAIR_JOB_CREATED',
        entityType: 'RepairJobCard',
        entityId: job.id,
        metadata: { jobNumber: job.jobNumber, advanceDepositMinor: params.input.advanceDepositMinor },
      },
    });
    return job;
  }

  async updateRepairJobCard(params: {
    db: TenantPrismaClient;
    jobId: string;
    input: UpdateRepairJobCardInput;
    actorUserId: string;
  }) {
    this.assertNoPlaintextPasscode(params.input.diagnosisNotes, 'Diagnosis notes');

    const existing = await params.db.repairJobCard.findUnique({ where: { id: params.jobId } });
    if (!existing) {
      throw new NotFoundException({ code: 'REPAIR_JOB_NOT_FOUND', message: 'Repair job card not found' });
    }

    const nextPaid =
      existing.paidTotalMinor + BigInt(params.input.additionalPaymentMinor ?? 0);

    const updated = await params.db.repairJobCard.update({
      where: { id: existing.id },
      data: {
        technicianId: params.input.technicianId ?? existing.technicianId,
        diagnosisNotes: params.input.diagnosisNotes ?? existing.diagnosisNotes,
        estimatedChargeMinor:
          params.input.estimatedChargeMinor !== undefined
            ? BigInt(params.input.estimatedChargeMinor)
            : existing.estimatedChargeMinor,
        laborChargeMinor:
          params.input.laborChargeMinor !== undefined
            ? BigInt(params.input.laborChargeMinor)
            : existing.laborChargeMinor,
        paidTotalMinor: nextPaid,
        status: params.input.status ?? existing.status,
        customerApprovedAt:
          params.input.status === 'APPROVED' && !existing.customerApprovedAt
            ? new Date()
            : existing.customerApprovedAt,
        collectedAt:
          params.input.status === 'COLLECTED' && !existing.collectedAt
            ? new Date()
            : existing.collectedAt,
        collectedByName: params.input.collectedByName ?? existing.collectedByName,
      },
      include: { parts: true },
    });

    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'MOBILE.REPAIR_JOB_UPDATED',
        entityType: 'RepairJobCard',
        entityId: updated.id,
        metadata: { status: updated.status, additionalPaymentMinor: params.input.additionalPaymentMinor ?? 0 },
      },
    });
    return updated;
  }

  async consumeRepairPart(params: {
    db: TenantPrismaClient;
    jobId: string;
    input: ConsumeRepairPartInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: `MOBILE_REPAIR_PART_${params.jobId}`,
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const result = await params.db.$transaction(async (tx) => {
          const job = await tx.repairJobCard.findUnique({ where: { id: params.jobId } });
          if (!job) {
            throw new NotFoundException({ code: 'REPAIR_JOB_NOT_FOUND', message: 'Repair job not found' });
          }
          if (job.status === 'COLLECTED' || job.status === 'CANCELLED') {
            throw new ConflictException({
              code: 'REPAIR_JOB_CLOSED',
              message: `Cannot consume spare parts for job in status ${job.status}`,
            });
          }

          const stockRes = await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: job.warehouseId,
            variantId: params.input.variantId,
            quantityDeltaDecimal: `-${params.input.quantityDecimal}`,
            movementType: 'SALE',
            allowNegativeStock: false,
            referenceType: 'RepairJobCard',
            referenceId: job.jobNumber,
            notes: `Spare part consumed for repair ${job.jobNumber}`,
            actorUserId: params.actorUserId,
          });

          const totalPartCostMinor = multiplyMinorByQuantity(
            stockRes.weightedAvgCostMinor,
            params.input.quantityDecimal,
          );
          const totalPartChargeMinor = multiplyMinorByQuantity(
            params.input.unitChargeMinor,
            params.input.quantityDecimal,
          );

          const usage = await tx.repairPartUsage.create({
            data: {
              repairJobCardId: job.id,
              variantId: params.input.variantId,
              quantity: params.input.quantityDecimal,
              unitCostMinor: BigInt(stockRes.weightedAvgCostMinor),
              unitChargeMinor: BigInt(params.input.unitChargeMinor),
            },
          });

          const updatedJob = await tx.repairJobCard.update({
            where: { id: job.id },
            data: {
              partsCostMinor: { increment: totalPartCostMinor },
              estimatedChargeMinor: { increment: totalPartChargeMinor },
            },
            include: { parts: true },
          });

          return { usage, job: updatedJob };
        });

        return serializeSafeJson(result);
      },
    });
  }

  async getRepairProfitabilityReport(db: TenantPrismaClient, branchId?: string) {
    const jobs = await db.repairJobCard.findMany({
      where: {
        branchId: branchId || undefined,
        status: { not: 'CANCELLED' },
      },
      include: { parts: true },
    });

    let totalPartsChargeMinor = 0n;
    let totalPartsCostMinor = 0n;
    let totalLaborChargeMinor = 0n;
    let totalCollectedMinor = 0n;
    const statusCounts: Record<string, number> = {};

    for (const job of jobs) {
      statusCounts[job.status] = (statusCounts[job.status] ?? 0) + 1;
      totalLaborChargeMinor += job.laborChargeMinor;
      totalPartsCostMinor += job.partsCostMinor;
      totalCollectedMinor += job.paidTotalMinor;
      for (const p of job.parts) {
        const qtyStr = p.quantity.toString();
        if (parseQuantityScaled(qtyStr) > 0n) {
          totalPartsChargeMinor += multiplyMinorByQuantity(Number(p.unitChargeMinor), qtyStr);
        }
      }
    }

    const totalRevenueMinor = totalLaborChargeMinor + totalPartsChargeMinor;
    const grossProfitMinor = totalRevenueMinor - totalPartsCostMinor;
    const marginPct =
      totalRevenueMinor > 0n
        ? Number((grossProfitMinor * 10000n) / totalRevenueMinor) / 100
        : 0;

    return {
      totalJobs: jobs.length,
      statusCounts,
      totalLaborChargeMinor: Number(totalLaborChargeMinor),
      totalPartsChargeMinor: Number(totalPartsChargeMinor),
      totalPartsCostMinor: Number(totalPartsCostMinor),
      totalRevenueMinor: Number(totalRevenueMinor),
      totalCollectedMinor: Number(totalCollectedMinor),
      grossProfitMinor: Number(grossProfitMinor),
      marginPct,
    };
  }
}
