import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import {
  divideRound,
  formatQuantityScaled,
  multiplyQuantity,
  parseQuantityScaled,
  toSafeNumber,
} from '@nexora/money';
import type { CreateReturnInput } from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { InventoryService } from '../inventory/inventory.service';

@Injectable()
export class ReturnsService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
  ) {}

  /**
   * Linked sales return & credit note reversal.
   * Never deletes original invoices; strictly blocks refunding more than
   * (originalQty - previouslyReturnedQty).
   */
  async processReturn(params: {
    db: TenantPrismaClient;
    input: CreateReturnInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: 'SALE_RETURN',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const originalSale = await params.db.sale.findUnique({
          where: { id: params.input.originalSaleId },
          include: { lines: true },
        });
        if (!originalSale || originalSale.status === 'HELD' || originalSale.status === 'VOIDED') {
          throw new NotFoundException({
            code: 'ORIGINAL_SALE_NOT_FOUND',
            message: 'Completed original sale not found',
          });
        }

        const lineMap = new Map(originalSale.lines.map((l) => [l.id, l]));
        let refundTotal = 0n;
        const preparedLines: Array<{
          saleLineId: string;
          variantId: string;
          quantityDecimal: string;
          nextReturnedDecimal: string;
          refundMinor: bigint;
          disposition: 'RESTOCKABLE' | 'DAMAGED';
        }> = [];

        for (const reqLine of params.input.lines) {
          const origLine = lineMap.get(reqLine.saleLineId);
          if (!origLine) {
            throw new BadRequestException({
              code: 'SALE_LINE_MISMATCH',
              message: `Sale line ${reqLine.saleLineId} does not belong to this invoice`,
            });
          }

          const origQtyScaled = parseQuantityScaled(origLine.quantity.toString());
          const alreadyReturnedScaled = parseQuantityScaled(origLine.returnedQuantity.toString());
          const requestedScaled = parseQuantityScaled(reqLine.quantityDecimal);
          const remainingScaled = origQtyScaled - alreadyReturnedScaled;

          if (requestedScaled > remainingScaled) {
            throw new BadRequestException({
              code: 'OVER_RETURN_BLOCKED',
              message: `Cannot return ${reqLine.quantityDecimal} of "${origLine.itemNameSnapshot}"; remaining returnable quantity is ${formatQuantityScaled(remainingScaled)}`,
            });
          }

          // Proportional exact refund based on original historical lineTotalMinor
          const refundMinor = divideRound(
            origLine.lineTotalMinor * requestedScaled,
            origQtyScaled,
            'HALF_UP',
          );
          refundTotal += refundMinor;

          preparedLines.push({
            saleLineId: origLine.id,
            variantId: origLine.variantId,
            quantityDecimal: reqLine.quantityDecimal,
            nextReturnedDecimal: formatQuantityScaled(alreadyReturnedScaled + requestedScaled),
            refundMinor,
            disposition: reqLine.disposition,
          });
        }

        const suffix = `${Date.now().toString().slice(-8)}-${Math.floor(Math.random() * 900 + 100)}`;
        const returnNumber = `RET-${suffix}`;
        const creditNoteNumber = `CN-${suffix}`;

        const created = await params.db.$transaction(async (tx) => {
          // Serialise returns per sale: two concurrent returns must not refund the same units
          await tx.$queryRaw`SELECT id FROM sales WHERE id = ${originalSale.id} FOR UPDATE`;
          const currentLines = await tx.saleLine.findMany({ where: { saleId: originalSale.id } });
          const changed = currentLines.some(
            (l) => !l.returnedQuantity.equals(lineMap.get(l.id)!.returnedQuantity),
          );
          if (changed) {
            throw new ConflictException({
              code: 'SALE_RETURN_CONFLICT',
              message: 'Another return was posted for this invoice; reload it and try again',
            });
          }
          const saleReturn = await tx.saleReturn.create({
            data: {
              returnNumber,
              idempotencyKey: params.input.idempotencyKey,
              originalSaleId: originalSale.id,
              refundMethod: params.input.refundMethod,
              refundTotalMinor: refundTotal,
              reason: params.input.reason,
              processedById: params.actorUserId,
              lines: {
                create: preparedLines.map((l) => ({
                  saleLineId: l.saleLineId,
                  quantity: l.quantityDecimal,
                  refundMinor: l.refundMinor,
                  disposition: l.disposition,
                })),
              },
              creditNote: {
                create: {
                  creditNoteNumber,
                  amountMinor: refundTotal,
                },
              },
            },
            include: { lines: true, creditNote: true },
          });

          // Trade invoices sell in units such as boxes, while stock is held in base units
          const deliveryNote = await tx.deliveryNote.findFirst({
            where: { invoicedSaleId: originalSale.id },
            include: { lines: true },
          });
          const baseUnitsPerSoldUnit = (saleLineId: string): string => {
            const soldLine = originalSale.lines.find((l) => l.id === saleLineId);
            const delivered = deliveryNote?.lines.find(
              (d) =>
                d.variantId === soldLine?.variantId &&
                soldLine.itemNameSnapshot.endsWith(`(${d.unitCode})`),
            );
            return delivered?.conversionFactor.toString() ?? '1';
          };

          for (const pl of preparedLines) {
            await tx.saleLine.update({
              where: { id: pl.saleLineId },
              data: { returnedQuantity: pl.nextReturnedDecimal },
            });

            if (pl.disposition === 'RESTOCKABLE') {
              await this.inventoryService.applyStockDeltaTx({
                tx,
                warehouseId: params.input.warehouseId,
                variantId: pl.variantId,
                quantityDeltaDecimal: multiplyQuantity(
                  pl.quantityDecimal,
                  baseUnitsPerSoldUnit(pl.saleLineId),
                ),
                movementType: 'SALE_RETURN',
                allowNegativeStock: false,
                referenceType: 'SaleReturn',
                referenceId: saleReturn.id,
                notes: `Restockable return ${returnNumber}`,
                actorUserId: params.actorUserId,
              });
            }
          }

          // Determine whether entire invoice is now fully returned
          const refreshedLines = await tx.saleLine.findMany({
            where: { saleId: originalSale.id },
          });
          const allReturned = refreshedLines.every(
            (l) =>
              parseQuantityScaled(l.returnedQuantity.toString()) >=
              parseQuantityScaled(l.quantity.toString()),
          );

          await tx.sale.update({
            where: { id: originalSale.id },
            data: { status: allReturned ? 'FULLY_RETURNED' : 'PARTIALLY_RETURNED' },
          });

          if (params.input.refundMethod === 'CASH' && params.input.registerShiftId) {
            await tx.registerShiftEntry.create({
              data: {
                registerShiftId: params.input.registerShiftId,
                type: 'CASH_REFUND',
                amountMinor: refundTotal,
                reason: `Cash refund ${returnNumber}`,
                referenceId: saleReturn.id,
                createdById: params.actorUserId,
              },
            });
            await tx.registerShift.update({
              where: { id: params.input.registerShiftId },
              data: { expectedCashMinor: { decrement: refundTotal } },
            });
          }

          if (params.input.refundMethod === 'STORE_CREDIT' && originalSale.customerId) {
            await tx.customer.update({
              where: { id: originalSale.customerId },
              data: { storeCreditMinor: { increment: refundTotal } },
            });
          }

          // Reverse proportional Loyalty Points earned on original sale using TenantSettings rate
          if (originalSale.customerId) {
            const tenantSettings = await tx.tenantSettings.findFirst();
            const loyaltyEarnPerMinor = Math.max(100, tenantSettings?.loyaltyEarnPerMinor ?? 10000);
            const earnedPointsToReverse = Math.floor(Number(refundTotal) / loyaltyEarnPerMinor);
            if (earnedPointsToReverse > 0) {
              const cust = await tx.customer.findUnique({ where: { id: originalSale.customerId } });
              if (cust) {
                const deduct = Math.min(cust.loyaltyPoints, earnedPointsToReverse);
                if (deduct > 0) {
                  const nextPts = cust.loyaltyPoints - deduct;
                  await tx.customer.update({
                    where: { id: cust.id },
                    data: { loyaltyPoints: nextPts },
                  });
                  await tx.loyaltyTransaction.create({
                    data: {
                      customerId: cust.id,
                      saleId: originalSale.id,
                      pointsDelta: -deduct,
                      balanceAfter: nextPts,
                      reason: `Loyalty reversal for return ${returnNumber}`,
                      createdById: params.actorUserId,
                    },
                  });
                }
              }
            }
          }

          // Automatically reverse proportional Sales Commissions on refund
          const earnedComms = await tx.salesCommission.findMany({
            where: { saleId: originalSale.id, status: 'EARNED' },
          });
          for (const comm of earnedComms) {
            const revCommMinor =
              originalSale.grandTotalMinor > 0n
                ? divideRound(
                    comm.commissionMinor * refundTotal,
                    originalSale.grandTotalMinor,
                    'HALF_UP',
                  )
                : comm.commissionMinor;
            if (revCommMinor > 0n) {
              if (allReturned) {
                await tx.salesCommission.update({
                  where: { id: comm.id },
                  data: { status: 'REVERSED' },
                });
              }
              await tx.salesCommission.create({
                data: {
                  saleId: originalSale.id,
                  saleReturnId: saleReturn.id,
                  staffUserId: comm.staffUserId,
                  rateBps: comm.rateBps,
                  commissionMinor: -revCommMinor,
                  status: 'REVERSED',
                },
              });
            }
          }

          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'SALE.RETURN_PROCESSED',
              entityType: 'SaleReturn',
              entityId: saleReturn.id,
              metadata: {
                returnNumber,
                creditNoteNumber,
                refundTotalMinor: toSafeNumber(refundTotal, 'refundTotalMinor'),
              },
            },
          });

          return saleReturn;
        });

        return serializeSafeJson(created);
      },
    });
  }
}
