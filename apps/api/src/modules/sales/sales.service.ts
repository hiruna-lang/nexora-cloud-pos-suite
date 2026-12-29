import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  PaymentMethod,
  PaymentVerificationMode,
  TenantPrismaClient,
} from '@nexora/db-tenant';
import {
  calculateCashChangeMinor,
  calculateSaleTotals,
  formatQuantityScaled,
  multiplyMinorByQuantity,
  parseQuantityScaled,
  QUANTITY_SCALE,
} from '@nexora/money';
import { hasAllPermissions, PERMISSIONS } from '@nexora/permissions';
import { renderThermalReceiptHtml, type ThermalPaperWidth } from '@nexora/printing';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import type { CheckoutSaleInput, QuoteSaleInput } from '@nexora/validation';
import { nextDocumentNumber } from '../../common/documents/document-number';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { applyScheduledPrices } from '../../common/pricing/scheduled-price';
import { requirePaymentMethods } from '../branches/payment-policy';
import { InventoryService } from '../inventory/inventory.service';

function resolvePaymentVerificationMode(method: PaymentMethod): PaymentVerificationMode {
  if (method === 'CASH') return 'CASH_DRAWER';
  if (method === 'CREDIT' || method === 'STORE_CREDIT' || method === 'GIFT_VOUCHER') {
    return 'ACCOUNT_LEDGER';
  }
  // Card, LankaQR, Bank Transfer, Cheque are explicitly recorded as MANUAL_EXTERNAL
  // until an approved Sri Lankan payment gateway is integrated and webhook-verified.
  return 'MANUAL_EXTERNAL';
}

@Injectable()
export class SalesService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
  ) {}

  /**
   * Prices a cart exactly as checkout does: scheduled and customer prices, override authority,
   * promotions, tax, service charge and rounding. The POS shows and collects this total.
   */
  private async priceCart(params: {
    db: TenantPrismaClient;
    user: AuthenticatedUser;
    input: QuoteSaleInput;
  }) {
    const settings = await params.db.tenantSettings.findFirst();
    const variantIds = Array.from(new Set(params.input.lines.map((l) => l.variantId)));
    const now = new Date();
    const [baseVariants, customerPrices, activePromotions] = await Promise.all([
      params.db.productVariant.findMany({
        where: { id: { in: variantIds }, isActive: true },
        include: {
          product: { include: { taxRule: true, collection: true } },
          recipe: { include: { ingredients: true } },
        },
      }),
      params.input.customerId
        ? params.db.customerPrice.findMany({
            where: { customerId: params.input.customerId, variantId: { in: variantIds } },
          })
        : [],
      params.input.applyPromotions !== false
        ? params.db.promotion.findMany({
            where: {
              isActive: true,
              startsAt: { lte: now },
              OR: [{ endsAt: null }, { endsAt: { gte: now } }],
            },
            orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
          })
        : [],
    ]);
    const variants = await applyScheduledPrices(
      params.db,
      { branchId: params.input.branchId },
      baseVariants,
      now,
    );
    const variantMap = new Map(variants.map((v) => [v.id, v]));
    // A restaurant bill keeps the prices agreed when it was ordered, including modifiers
    const orderItems = params.input.restaurantOrderId
      ? await params.db.restaurantOrderItem.findMany({
          where: {
            orderId: params.input.restaurantOrderId,
            isCancelled: false,
            order: { branchId: params.input.branchId },
          },
          select: { variantId: true, quantity: true, unitPriceMinor: true },
        })
      : [];
    const takeOrderedPrice = (variantId: string, quantityDecimal: string) => {
      const index = orderItems.findIndex(
        (i) =>
          i.variantId === variantId &&
          parseQuantityScaled(i.quantity.toString()) === parseQuantityScaled(quantityDecimal),
      );
      return index < 0 ? undefined : Number(orderItems.splice(index, 1)[0]!.unitPriceMinor);
    };
    const custPriceMap = new Map(customerPrices.map((cp) => [cp.variantId, Number(cp.priceMinor)]));
    const couponUpper = params.input.couponCode?.trim().toUpperCase();

    // Validate every line, authority for overrides, customer prices & server-enforced promotions
    const calcLines = params.input.lines.map((line, idx) => {
      const variant = variantMap.get(line.variantId);
      if (!variant || !variant.product.isActive) {
        throw new NotFoundException({
          code: 'VARIANT_NOT_FOUND',
          message: `Product variant ${line.variantId} is unavailable`,
        });
      }

      let effectivePriceMinor =
        takeOrderedPrice(variant.id, line.quantityDecimal) ??
        custPriceMap.get(variant.id) ??
        Number(variant.sellingPriceMinor);
      if (line.overrideUnitPriceMinor !== undefined) {
        if (!hasAllPermissions(params.user.permissions, [PERMISSIONS.POS_PRICE_OVERRIDE])) {
          throw new ForbiddenException({
            code: 'PRICE_OVERRIDE_FORBIDDEN',
            message: 'Price override requires manager authorisation permission',
          });
        }
        if (
          variant.minSellingPriceMinor !== null &&
          BigInt(line.overrideUnitPriceMinor) < variant.minSellingPriceMinor
        ) {
          throw new BadRequestException({
            code: 'BELOW_MIN_SELLING_PRICE',
            message: `Override price for ${variant.name} is below configured minimum selling price`,
          });
        }
        effectivePriceMinor = line.overrideUnitPriceMinor;
      }

      // Evaluate active promotions + collection markdown when line has no manual override discount
      let effectiveDiscount = line.discount;
      if (
        params.input.applyPromotions !== false &&
        line.discount.type === 'NONE' &&
        line.overrideUnitPriceMinor === undefined
      ) {
        const lineGrossBig = multiplyMinorByQuantity(effectivePriceMinor, line.quantityDecimal);
        const qtyScaled = parseQuantityScaled(line.quantityDecimal);
        let remainingBig = lineGrossBig;

        const colMarkdownBps = variant.product.collection?.markdownBps ?? 0;
        if (colMarkdownBps > 0 && remainingBig > 0n) {
          remainingBig -= (remainingBig * BigInt(colMarkdownBps) + 5000n) / 10000n;
        }

        for (const promo of activePromotions) {
          if (promo.couponCode && promo.couponCode !== couponUpper) continue;
          if (promo.targetVariantId && promo.targetVariantId !== variant.id) continue;
          if (promo.targetCategoryId && promo.targetCategoryId !== variant.product.categoryId) {
            continue;
          }

          let discBig = 0n;
          if (promo.type === 'FIXED_AMOUNT' && promo.discountMinor) {
            discBig = promo.discountMinor > remainingBig ? remainingBig : promo.discountMinor;
          } else if (promo.type === 'PERCENTAGE' && promo.discountBps) {
            discBig = (remainingBig * BigInt(promo.discountBps) + 5000n) / 10000n;
          } else if (promo.type === 'QUANTITY_TIER' && promo.minQty) {
            if (qtyScaled >= parseQuantityScaled(promo.minQty.toString())) {
              if (promo.discountBps) {
                discBig = (remainingBig * BigInt(promo.discountBps) + 5000n) / 10000n;
              } else if (promo.discountMinor) {
                discBig = promo.discountMinor > remainingBig ? remainingBig : promo.discountMinor;
              }
            }
          } else if (promo.type === 'BUNDLE' && promo.minQty && promo.discountMinor) {
            const bundleSize = parseQuantityScaled(promo.minQty.toString());
            if (bundleSize > 0n && qtyScaled >= bundleSize) {
              discBig = (qtyScaled / bundleSize) * promo.discountMinor;
              if (discBig > remainingBig) discBig = remainingBig;
            }
          } else if (promo.type === 'BOGO' && promo.buyQty && promo.getQty) {
            const wholeUnits = Number(qtyScaled / QUANTITY_SCALE);
            const groupSize = promo.buyQty + promo.getQty;
            if (groupSize > 0 && wholeUnits >= groupSize) {
              const freeUnits = Math.floor(wholeUnits / groupSize) * promo.getQty;
              discBig = BigInt(freeUnits) * BigInt(effectivePriceMinor);
              if (discBig > remainingBig) discBig = remainingBig;
            }
          }

          if (discBig > 0n) {
            remainingBig -= discBig;
            if (!promo.stackable) break;
          }
        }

        const promoDiscMinor = Number(lineGrossBig - remainingBig);
        if (promoDiscMinor > 0) {
          effectiveDiscount = { type: 'FIXED_MINOR', amountMinor: promoDiscMinor };
        }
      }

      const taxRule = variant.product.taxRule;
      const taxActive =
        taxRule &&
        taxRule.isActive &&
        taxRule.effectiveFrom <= now &&
        (taxRule.effectiveTo === null || taxRule.effectiveTo >= now);

      return {
        lineId: `line-${idx}`,
        unitPriceMinor: effectivePriceMinor,
        quantityDecimal: line.quantityDecimal,
        discount: effectiveDiscount,
        tax: taxActive
          ? { rateBps: taxRule.rateBps, isInclusive: taxRule.isInclusive }
          : { rateBps: 0, isInclusive: false },
      };
    });

    const totals = calculateSaleTotals({
      lines: calcLines,
      invoiceDiscount: params.input.invoiceDiscount,
      serviceChargeBps: params.input.serviceChargeBps,
      cashRoundingUnitMinor:
        params.input.cashRoundingUnitMinor || (settings?.cashRoundingUnitMinor ?? 0),
    });
    return { settings, variantMap, totals };
  }

  async quote(params: { db: TenantPrismaClient; user: AuthenticatedUser; input: QuoteSaleInput }) {
    return (await this.priceCart(params)).totals;
  }

  /**
   * Authoritative Server-Side Checkout Transaction:
   * - Idempotent per idempotencyKey
   * - Never trusts client-computed totals
   * - Verifies price override permissions & minimum selling price
   * - Atomically writes Sale, SaleLines, Invoice, Payments, StockMovements,
   *   RegisterShiftEntry (for cash), OutboxEvent, PrintJob, and AuditEvent
   * - Deducts recipe ingredients ONCE when policy is ON_SALE (prevents double deduction)
   */
  async checkout(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    input: CheckoutSaleInput;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: 'POS_CHECKOUT',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const shift = await params.db.registerShift.findUnique({
          where: { id: params.input.registerShiftId },
        });
        if (!shift || shift.status !== 'OPEN' || shift.branchId !== params.input.branchId) {
          throw new BadRequestException({
            code: 'REGISTER_SHIFT_NOT_OPEN',
            message: 'An open register shift on this branch is required to process sales',
          });
        }

        const { settings, variantMap, totals } = await this.priceCart(params);

        // Validate payment coverage when completing (non-held) sale
        const totalPaidMinor = params.input.payments.reduce((sum, p) => sum + p.amountMinor, 0);
        const hasCreditPayment = params.input.payments.some((p) => p.method === 'CREDIT');

        if (!params.input.holdOnly) {
          if (totalPaidMinor < totals.grandTotalMinor && !hasCreditPayment) {
            throw new BadRequestException({
              code: 'INSUFFICIENT_PAYMENT',
              message: `Payment total (${totalPaidMinor}) is less than grand total (${totals.grandTotalMinor})`,
            });
          }
          if (totalPaidMinor > totals.grandTotalMinor) {
            throw new BadRequestException({
              code: 'PAYMENT_EXCEEDS_TOTAL',
              message: 'The total changed or the payment is too high. Check the total and try again.',
            });
          }
          if (hasCreditPayment && !params.input.customerId) {
            throw new BadRequestException({
              code: 'CUSTOMER_REQUIRED_FOR_CREDIT',
              message: 'A customer account must be selected for credit sales',
            });
          }
        }

        const totalCashTenderedMinor = params.input.payments
          .filter((p) => p.method === 'CASH')
          .reduce((sum, p) => sum + (p.tenderedMinor ?? p.amountMinor), 0);
        const totalCashAppliedMinor = params.input.payments
          .filter((p) => p.method === 'CASH')
          .reduce((sum, p) => sum + p.amountMinor, 0);
        const changeMinor = calculateCashChangeMinor(totalCashTenderedMinor, totalCashAppliedMinor);

        const suffix = `${Date.now().toString().slice(-8)}-${Math.floor(Math.random() * 900 + 100)}`;
        const saleNumber = `SAL-${suffix}`;
        const invoicePrefix = settings?.invoicePrefix ?? 'INV';

        const createdSale = await params.db.$transaction(async (tx) => {
          if (!params.input.holdOnly) {
            await requirePaymentMethods(tx, params.input.branchId, params.input.payments);
          }
          if (params.input.resumesHeldSaleId) {
            // Closes the held bill in the same transaction, so two tills cannot both sell it
            const { count } = await tx.sale.updateMany({
              where: {
                id: params.input.resumesHeldSaleId,
                branchId: params.input.branchId,
                status: 'HELD',
              },
              data: { status: 'VOIDED', notes: `Resumed as ${saleNumber}` },
            });
            if (count === 0) {
              throw new ConflictException({
                code: 'HELD_SALE_UNAVAILABLE',
                message: 'This held bill was already resumed or voided',
              });
            }
          }

          // Verify credit limit atomically when credit payment is used
          const creditAmount = params.input.payments
            .filter((p) => p.method === 'CREDIT')
            .reduce((sum, p) => sum + p.amountMinor, 0);

          if (!params.input.holdOnly && creditAmount > 0 && params.input.customerId) {
            const customer = await tx.customer.findUnique({
              where: { id: params.input.customerId },
            });
            if (!customer || !customer.isActive) {
              throw new NotFoundException({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found' });
            }
            const projectedBalance = customer.balanceMinor + BigInt(creditAmount);
            if (customer.creditLimitMinor > 0n && projectedBalance > customer.creditLimitMinor) {
              throw new BadRequestException({
                code: 'CREDIT_LIMIT_EXCEEDED',
                message: 'Sale exceeds customer credit limit',
              });
            }
            await tx.customer.update({
              where: { id: customer.id },
              data: { balanceMinor: projectedBalance },
            });
          }

          // Atomic Gift Voucher & Store Credit balance verification + deduction inside checkout transaction
          if (!params.input.holdOnly) {
            for (const pay of params.input.payments) {
              if (pay.method === 'GIFT_VOUCHER') {
                const vCode = (pay.voucherCode ?? pay.referenceNo ?? '').trim().toUpperCase();
                if (!vCode) {
                  throw new BadRequestException({
                    code: 'VOUCHER_CODE_REQUIRED',
                    message: 'Gift voucher code is required for GIFT_VOUCHER payments',
                  });
                }
                const lockedVouchers = await tx.$queryRaw<
                  Array<{ id: string; balanceMinor: bigint; status: string; expiresAt: Date | null }>
                >`SELECT id, "balanceMinor", status::text AS status, "expiresAt"
                   FROM gift_vouchers WHERE code = ${vCode} FOR UPDATE`;
                const v = lockedVouchers[0];
                if (!v || v.status !== 'ACTIVE') {
                  throw new BadRequestException({
                    code: 'VOUCHER_INVALID',
                    message: `Gift voucher "${vCode}" is invalid or inactive`,
                  });
                }
                if (v.expiresAt && v.expiresAt <= new Date()) {
                  await tx.giftVoucher.update({ where: { id: v.id }, data: { status: 'EXPIRED' } });
                  throw new BadRequestException({
                    code: 'VOUCHER_EXPIRED',
                    message: `Gift voucher "${vCode}" has expired`,
                  });
                }
                const payBig = BigInt(pay.amountMinor);
                if (payBig > v.balanceMinor) {
                  throw new BadRequestException({
                    code: 'VOUCHER_INSUFFICIENT_BALANCE',
                    message: `Gift voucher "${vCode}" has insufficient balance`,
                  });
                }
                const nextBal = v.balanceMinor - payBig;
                await tx.giftVoucher.update({
                  where: { id: v.id },
                  data: { balanceMinor: nextBal, status: nextBal === 0n ? 'REDEEMED' : 'ACTIVE' },
                });
              }

              if (pay.method === 'STORE_CREDIT') {
                if (!params.input.customerId) {
                  throw new BadRequestException({
                    code: 'CUSTOMER_REQUIRED_FOR_STORE_CREDIT',
                    message: 'A customer account is required to redeem store credit',
                  });
                }
                const cust = await tx.customer.findUnique({ where: { id: params.input.customerId } });
                if (!cust || cust.storeCreditMinor < BigInt(pay.amountMinor)) {
                  throw new BadRequestException({
                    code: 'INSUFFICIENT_STORE_CREDIT',
                    message: 'Customer has insufficient store credit balance',
                  });
                }
                await tx.customer.update({
                  where: { id: cust.id },
                  data: { storeCreditMinor: { decrement: BigInt(pay.amountMinor) } },
                });
              }
            }
          }

          let totalCogs = 0n;
          const lineRecords: Array<{
            variantId: string;
            itemNameSnapshot: string;
            skuSnapshot: string;
            quantity: string;
            unitPriceMinor: bigint;
            unitCostMinor: bigint;
            lineDiscountMinor: bigint;
            taxRateBpsSnapshot: number;
            taxMinor: bigint;
            lineTotalMinor: bigint;
            notes?: string;
          }> = [];

          for (let i = 0; i < params.input.lines.length; i++) {
            const inputLine = params.input.lines[i]!;
            const computed = totals.lines[i]!;
            const variant = variantMap.get(inputLine.variantId)!;
            let unitCostMinor = Number(variant.costMinor);

            if (variant.isSoldOut) {
              throw new ConflictException({
                code: 'ITEM_SOLD_OUT',
                message: `${variant.name} is currently marked SOLD OUT.`,
              });
            }
            if (!params.input.holdOnly) {
              const shouldDeductRecipe =
                variant.recipe &&
                variant.recipe.deductOnSale &&
                (settings?.ingredientDeductionPolicy ?? 'ON_SALE') === 'ON_SALE';

              if (shouldDeductRecipe && variant.recipe) {
                const qtyScaled = parseQuantityScaled(inputLine.quantityDecimal);
                const yieldScaled = parseQuantityScaled(variant.recipe.yieldQty.toString());
                for (const ing of variant.recipe.ingredients) {
                  const perYieldScaled = parseQuantityScaled(ing.quantityPerYield.toString());
                  // ingredientQty = (soldQty * perYield) / yieldQty
                  const neededScaled = (qtyScaled * perYieldScaled) / (yieldScaled || QUANTITY_SCALE);
                  if (neededScaled > 0n) {
                    const deltaStr = `-${formatQuantityScaled(neededScaled)}`;
                    const ingResult = await this.inventoryService.applyStockDeltaTx({
                      tx,
                      warehouseId: params.input.warehouseId,
                      variantId: ing.ingredientVariantId,
                      quantityDeltaDecimal: deltaStr,
                      movementType: 'RECIPE_CONSUMPTION',
                      allowNegativeStock: settings?.allowNegativeStock ?? false,
                      referenceType: 'Sale',
                      referenceId: saleNumber,
                      notes: `Recipe consumption for ${variant.name}`,
                      actorUserId: params.user.id,
                    });
                    totalCogs += multiplyMinorByQuantity(
                      ingResult.weightedAvgCostMinor,
                      formatQuantityScaled(neededScaled),
                    );
                  }
                }
              } else if (variant.product.itemType === 'STOCK') {
                const stockResult = await this.inventoryService.applyStockDeltaTx({
                  tx,
                  warehouseId: params.input.warehouseId,
                  variantId: variant.id,
                  quantityDeltaDecimal: `-${inputLine.quantityDecimal}`,
                  movementType: 'SALE',
                  allowNegativeStock: settings?.allowNegativeStock ?? false,
                  referenceType: 'Sale',
                  referenceId: saleNumber,
                  actorUserId: params.user.id,
                });
                unitCostMinor = stockResult.weightedAvgCostMinor;
                totalCogs += multiplyMinorByQuantity(unitCostMinor, inputLine.quantityDecimal);
              }
            }

            lineRecords.push({
              variantId: variant.id,
              itemNameSnapshot: variant.name,
              skuSnapshot: variant.sku,
              quantity: inputLine.quantityDecimal,
              unitPriceMinor: BigInt(computed.unitPriceMinor),
              unitCostMinor: BigInt(unitCostMinor),
              lineDiscountMinor: BigInt(computed.lineDiscountMinor),
              taxRateBpsSnapshot: variant.product.taxRule?.rateBps ?? 0,
              taxMinor: BigInt(computed.taxMinor),
              lineTotalMinor: BigInt(computed.lineTotalMinor),
              notes: inputLine.notes,
            });
          }

          const invoiceNumber = params.input.holdOnly
            ? ''
            : await nextDocumentNumber(tx, 'INVOICE', `${invoicePrefix}-${suffix}`);

          const sale = await tx.sale.create({
            data: {
              saleNumber,
              idempotencyKey: params.input.idempotencyKey,
              branchId: params.input.branchId,
              terminalId: params.input.terminalId,
              registerShiftId: params.input.registerShiftId,
              cashierId: params.user.id,
              customerId: params.input.customerId,
              restaurantOrderId: params.input.restaurantOrderId,
              status: params.input.holdOnly ? 'HELD' : 'COMPLETED',
              currencyCode: params.tenant.currencyCode,
              grossSubtotalMinor: BigInt(totals.grossSubtotalMinor),
              totalDiscountMinor: BigInt(totals.totalDiscountMinor),
              netSubtotalMinor: BigInt(totals.netSubtotalMinor),
              serviceChargeMinor: BigInt(totals.serviceChargeMinor),
              taxTotalMinor: BigInt(totals.taxTotalMinor),
              roundingAdjustmentMinor: BigInt(totals.roundingAdjustmentMinor),
              grandTotalMinor: BigInt(totals.grandTotalMinor),
              paidTotalMinor: BigInt(params.input.holdOnly ? 0 : totalPaidMinor),
              changeMinor: BigInt(params.input.holdOnly ? 0 : changeMinor),
              totalCogsMinor: totalCogs,
              notes: params.input.notes,
              completedAt: params.input.holdOnly ? null : new Date(),
              lines: { create: lineRecords },
              invoice: params.input.holdOnly
                ? undefined
                : {
                    create: {
                      invoiceNumber,
                      isDemo: params.tenant.isDemo,
                    },
                  },
              payments: params.input.holdOnly
                ? undefined
                : {
                    create: params.input.payments.map((p) => ({
                      method: p.method,
                      verificationMode: resolvePaymentVerificationMode(p.method),
                      amountMinor: BigInt(p.amountMinor),
                      tenderedMinor: p.tenderedMinor !== undefined ? BigInt(p.tenderedMinor) : null,
                      referenceNo: p.referenceNo,
                      recordedById: params.user.id,
                    })),
                  },
            },
            include: {
              lines: true,
              invoice: true,
              payments: true,
            },
          });

          // Update open cash drawer expected balance for cash sales
          if (!params.input.holdOnly && totalCashAppliedMinor > 0) {
            await tx.registerShiftEntry.create({
              data: {
                registerShiftId: shift.id,
                type: 'CASH_SALE',
                amountMinor: BigInt(totalCashAppliedMinor),
                reason: `Sale ${saleNumber}`,
                referenceId: sale.id,
                createdById: params.user.id,
              },
            });
            await tx.registerShift.update({
              where: { id: shift.id },
              data: { expectedCashMinor: { increment: BigInt(totalCashAppliedMinor) } },
            });
          }

          // Close linked Restaurant Order & free Table when full settlement completes
          if (!params.input.holdOnly && params.input.restaurantOrderId) {
            const order = await tx.restaurantOrder.findUnique({
              where: { id: params.input.restaurantOrderId },
            });
            if (order) {
              await tx.restaurantOrder.update({
                where: { id: order.id },
                data: { status: 'PAID', closedAt: new Date(), version: { increment: 1 } },
              });
              if (order.tableId) {
                await tx.restaurantTable.update({
                  where: { id: order.tableId },
                  data: { status: 'AVAILABLE', version: { increment: 1 } },
                });
              }
            }
          }

          // Durable Outbox & Print Job (non-blocking: printer failure NEVER duplicates or rolls back sale)
          if (!params.input.holdOnly) {
            await tx.outboxEvent.create({
              data: {
                aggregateType: 'Sale',
                aggregateId: sale.id,
                eventType: 'SALE_COMPLETED',
                payload: {
                  saleId: sale.id,
                  saleNumber,
                  invoiceNumber,
                  grandTotalMinor: totals.grandTotalMinor,
                },
              },
            });

            await tx.printJob.create({
              data: {
                jobType: 'RECEIPT',
                printerProfile: 'DEFAULT_THERMAL_80MM',
                payload: { saleId: sale.id, invoiceNumber },
                status: 'QUEUED',
              },
            });

            // Automatic Loyalty Points earning (1 point per LKR 100 spent) & optional redemption
            if (params.input.customerId) {
              const cust = await tx.customer.findUnique({ where: { id: params.input.customerId } });
              if (cust) {
                let nextPoints = cust.loyaltyPoints;
                const redeemPts = params.input.redeemLoyaltyPoints ?? 0;
                if (redeemPts > 0) {
                  if (redeemPts > nextPoints) {
                    throw new BadRequestException({
                      code: 'INSUFFICIENT_LOYALTY_POINTS',
                      message: `Customer only has ${nextPoints} loyalty points available`,
                    });
                  }
                  nextPoints -= redeemPts;
                  await tx.loyaltyTransaction.create({
                    data: {
                      customerId: cust.id,
                      saleId: sale.id,
                      pointsDelta: -redeemPts,
                      balanceAfter: nextPoints,
                      reason: `Redeemed on ${saleNumber}`,
                      createdById: params.user.id,
                    },
                  });
                }
                const loyaltyEarnPerMinor = Math.max(100, settings?.loyaltyEarnPerMinor ?? 10000);
                const earnedPoints = Math.floor(totals.grandTotalMinor / loyaltyEarnPerMinor);
                if (earnedPoints > 0) {
                  nextPoints += earnedPoints;
                  await tx.loyaltyTransaction.create({
                    data: {
                      customerId: cust.id,
                      saleId: sale.id,
                      pointsDelta: earnedPoints,
                      balanceAfter: nextPoints,
                      reason: `Earned on ${saleNumber}`,
                      createdById: params.user.id,
                    },
                  });
                }
                if (nextPoints !== cust.loyaltyPoints) {
                  await tx.customer.update({
                    where: { id: cust.id },
                    data: { loyaltyPoints: nextPoints },
                  });
                }
              }
            }

            // Automatic Sales Rep Commission accrual when specified
            if (params.input.salesRepId && params.input.commissionRateBps && params.input.commissionRateBps > 0) {
              const commMinor =
                (sale.netSubtotalMinor * BigInt(params.input.commissionRateBps) + 5000n) / 10000n;
              if (commMinor > 0n) {
                await tx.salesCommission.create({
                  data: {
                    saleId: sale.id,
                    staffUserId: params.input.salesRepId,
                    rateBps: params.input.commissionRateBps,
                    commissionMinor: commMinor,
                    status: 'EARNED',
                  },
                });
              }
            }
          }

          await tx.auditEvent.create({
            data: {
              actorUserId: params.user.id,
              action: params.input.holdOnly ? 'SALE.HELD' : 'SALE.COMPLETED',
              entityType: 'Sale',
              entityId: sale.id,
              metadata: {
                saleNumber,
                grandTotalMinor: totals.grandTotalMinor,
                paymentCount: params.input.payments.length,
                resumedHeldSaleId: params.input.resumesHeldSaleId,
              },
            },
          });

          return sale;
        });

        return serializeSafeJson(createdSale);
      },
    });
  }

  async listSales(params: {
    db: TenantPrismaClient;
    branchIds: string[];
    status?: 'HELD' | 'COMPLETED' | 'PARTIALLY_RETURNED' | 'FULLY_RETURNED';
    page: number;
    pageSize: number;
  }) {
    const where = {
      branchId: { in: params.branchIds },
      ...(params.status ? { status: params.status } : {}),
    };
    const [total, items] = await Promise.all([
      params.db.sale.count({ where }),
      params.db.sale.findMany({
        where,
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
        include: {
          invoice: true,
          cashier: { select: { fullName: true } },
          customer: { select: { name: true, phone: true } },
          payments: true,
          lines: true,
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

  async getReceiptHtml(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    saleId: string;
    width: ThermalPaperWidth;
    isReprint: boolean;
    actorUserId: string;
  }) {
    const sale = await params.db.sale.findUnique({
      where: { id: params.saleId },
      include: {
        branch: true,
        terminal: true,
        cashier: { select: { fullName: true } },
        customer: { select: { name: true } },
        restaurantOrder: { include: { table: true } },
        invoice: true,
        lines: true,
        payments: true,
      },
    });

    if (!sale || !sale.invoice) {
      throw new NotFoundException({ code: 'INVOICE_NOT_FOUND', message: 'Completed invoice not found' });
    }

    let reprintCount = sale.invoice.reprintCount;
    if (params.isReprint) {
      const updatedInv = await params.db.invoice.update({
        where: { id: sale.invoice.id },
        data: { reprintCount: { increment: 1 } },
      });
      reprintCount = updatedInv.reprintCount;
      await params.db.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'INVOICE.REPRINTED',
          entityType: 'Invoice',
          entityId: sale.invoice.id,
          metadata: { reprintCount },
        },
      });
    }

    const settings = await params.db.tenantSettings.findFirst();
    const html = renderThermalReceiptHtml(
      {
        businessName: settings?.businessName ?? params.tenant.businessName,
        branchName: sale.branch.name,
        address: sale.branch.address,
        phone: sale.branch.phone,
        taxRegistrationNo: settings?.taxRegistrationNo ?? undefined,
        invoiceNumber: sale.invoice.invoiceNumber,
        issuedAtUtc: sale.invoice.issuedAt.toISOString(),
        cashierName: sale.cashier.fullName,
        terminalCode: sale.terminal.code,
        tableLabel: sale.restaurantOrder?.table?.code,
        customerName: sale.customer?.name,
        currencyCode: sale.currencyCode,
        isDemo: params.tenant.isDemo || sale.invoice.isDemo,
        reprintCount,
        lines: sale.lines.map((l) => ({
          name: l.itemNameSnapshot,
          quantityDecimal: l.quantity.toString(),
          unitPriceMinor: Number(l.unitPriceMinor),
          lineTotalMinor: Number(l.lineTotalMinor),
          discountMinor: Number(l.lineDiscountMinor),
        })),
        subtotalMinor: Number(sale.grossSubtotalMinor),
        discountMinor: Number(sale.totalDiscountMinor),
        taxMinor: Number(sale.taxTotalMinor),
        serviceChargeMinor: Number(sale.serviceChargeMinor),
        roundingAdjustmentMinor: Number(sale.roundingAdjustmentMinor),
        grandTotalMinor: Number(sale.grandTotalMinor),
        payments: sale.payments.map((p) => ({
          method: p.method,
          amountMinor: Number(p.amountMinor),
          isManualExternal: p.verificationMode === 'MANUAL_EXTERNAL',
        })),
        changeMinor: Number(sale.changeMinor),
        headerNote: sale.branch.receiptHeader ?? undefined,
        footerNote: sale.branch.receiptFooter ?? settings?.receiptFooter ?? undefined,
      },
      params.width,
    );

    return { invoiceNumber: sale.invoice.invoiceNumber, reprintCount, html };
  }
}
