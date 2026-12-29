import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import {
  divideRound,
  formatQuantityScaled,
  multiplyMinorByQuantity,
  parseQuantityScaled,
  QUANTITY_SCALE,
} from '@nexora/money';
import type {
  BakeryPlanRequestInput,
  CreateCustomCakeOrderInput,
  ExecuteProductionBatchInput,
  UpdateCustomCakeOrderInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../../common/filters/global-exception.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { InventoryService } from '../../inventory/inventory.service';

/**
 * Product 08 — Bakery POS Service.
 * Executes atomic BOM production batches that consume raw ingredients ONCE and produce
 * finished daily stock + shelf-life batches. Sets `recipe.deductOnSale = false` so subsequent
 * counter sales deduct finished goods rather than deducting raw ingredients a second time.
 */
@Injectable()
export class BakeryService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
  ) {}

  async executeProductionBatch(params: {
    db: TenantPrismaClient;
    input: ExecuteProductionBatchInput;
    actorUserId: string;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: 'BAKERY_PRODUCTION_BATCH',
      key: params.input.idempotencyKey,
      payload: params.input,
      handler: async () => {
        const result = await params.db.$transaction(async (tx) => {
          const recipe = await tx.recipe.findUnique({
            where: { variantId: params.input.finishedVariantId },
            include: { ingredients: true, variant: true },
          });
          if (!recipe || recipe.ingredients.length === 0) {
            throw new NotFoundException({
              code: 'BAKERY_RECIPE_NOT_FOUND',
              message: 'A bill of materials / recipe with ingredients is required for production batching.',
            });
          }

          // Guarantee retail POS checkout will deduct finished goods, NOT ingredients a second time
          if (recipe.deductOnSale) {
            await tx.recipe.update({
              where: { id: recipe.id },
              data: { deductOnSale: false },
            });
          }

          const batchNumber = `PRD-${Date.now().toString(36).toUpperCase()}`;
          const plannedScaled = parseQuantityScaled(params.input.plannedQtyDecimal);
          const actualScaled = parseQuantityScaled(params.input.actualQtyDecimal);
          const yieldScaled = parseQuantityScaled(recipe.yieldQty.toString()) || QUANTITY_SCALE;

          let totalIngredientCostMinor = 0n;

          // Atomically consume raw materials according to planned production batch
          for (const ing of recipe.ingredients) {
            const perYieldScaled = parseQuantityScaled(ing.quantityPerYield.toString());
            const neededScaled = (plannedScaled * perYieldScaled) / yieldScaled;
            if (neededScaled > 0n) {
              const neededStr = formatQuantityScaled(neededScaled);
              const res = await this.inventoryService.applyStockDeltaTx({
                tx,
                warehouseId: params.input.warehouseId,
                variantId: ing.ingredientVariantId,
                quantityDeltaDecimal: `-${neededStr}`,
                movementType: 'RECIPE_CONSUMPTION',
                allowNegativeStock: false,
                referenceType: 'ProductionBatch',
                referenceId: batchNumber,
                notes: `Bakery production batch ${batchNumber} for ${recipe.variant.name}`,
                actorUserId: params.actorUserId,
              });
              totalIngredientCostMinor += multiplyMinorByQuantity(
                res.weightedAvgCostMinor,
                neededStr,
              );
            }
          }

          // Compute exact unit cost of produced finished good based on actual yield
          const unitBatchCostMinor =
            actualScaled > 0n
              ? divideRound(totalIngredientCostMinor * QUANTITY_SCALE, actualScaled, 'HALF_UP')
              : 0n;

          // Add finished good to sellable inventory balance
          await this.inventoryService.applyStockDeltaTx({
            tx,
            warehouseId: params.input.warehouseId,
            variantId: params.input.finishedVariantId,
            quantityDeltaDecimal: params.input.actualQtyDecimal,
            movementType: 'GRN',
            unitCostMinor: Number(unitBatchCostMinor),
            allowNegativeStock: false,
            referenceType: 'ProductionBatch',
            referenceId: batchNumber,
            notes: `Finished goods produced from batch ${batchNumber}`,
            actorUserId: params.actorUserId,
          });

          const mfgDate = new Date();
          const expiryDate = new Date(
            mfgDate.getTime() + params.input.shelfLifeDays * 86_400_000,
          );

          // Record shelf-life batch for FEFO & near-expiry tracking
          await tx.inventoryBatch.create({
            data: {
              warehouseId: params.input.warehouseId,
              variantId: params.input.finishedVariantId,
              batchNumber,
              mfgDate,
              expiryDate,
              quantityOnHand: params.input.actualQtyDecimal,
              unitCostMinor: unitBatchCostMinor,
            },
          });

          const batch = await tx.productionBatch.create({
            data: {
              batchNumber,
              idempotencyKey: params.input.idempotencyKey,
              branchId: params.input.branchId,
              warehouseId: params.input.warehouseId,
              recipeId: recipe.id,
              finishedVariantId: params.input.finishedVariantId,
              plannedQty: params.input.plannedQtyDecimal,
              actualQty: params.input.actualQtyDecimal,
              lossQty: params.input.lossQtyDecimal,
              ingredientCostMinor: totalIngredientCostMinor,
              unitBatchCostMinor,
              mfgDate,
              expiryDate,
              status: 'COMPLETED',
              notes: params.input.notes,
              producedById: params.actorUserId,
              completedAt: new Date(),
            },
          });

          await tx.auditEvent.create({
            data: {
              actorUserId: params.actorUserId,
              action: 'BAKERY.PRODUCTION_BATCH_COMPLETED',
              entityType: 'ProductionBatch',
              entityId: batch.id,
              metadata: {
                batchNumber,
                plannedQty: params.input.plannedQtyDecimal,
                actualQty: params.input.actualQtyDecimal,
                ingredientCostMinor: Number(totalIngredientCostMinor),
                unitBatchCostMinor: Number(unitBatchCostMinor),
              },
            },
          });

          return batch;
        });

        return serializeSafeJson(result);
      },
    });
  }

  async listProductionBatches(db: TenantPrismaClient, branchId?: string) {
    const batches = await db.productionBatch.findMany({
      where: { branchId: branchId || undefined },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const variantIds = Array.from(new Set(batches.map((b) => b.finishedVariantId)));
    const variants = variantIds.length
      ? await db.productVariant.findMany({ where: { id: { in: variantIds } } })
      : [];
    const varMap = new Map(variants.map((v) => [v.id, v]));
    return batches.map((b) => ({
      ...b,
      finishedProductName: varMap.get(b.finishedVariantId)?.name ?? b.finishedVariantId,
      sku: varMap.get(b.finishedVariantId)?.sku ?? '',
    }));
  }

  async createCustomCakeOrder(params: {
    db: TenantPrismaClient;
    input: CreateCustomCakeOrderInput;
    actorUserId: string;
  }) {
    if (params.input.advanceDepositMinor > params.input.totalMinor) {
      throw new BadRequestException({
        code: 'DEPOSIT_EXCEEDS_TOTAL',
        message: 'Advance deposit cannot exceed custom cake order total.',
      });
    }
    const order = await params.db.customCakeOrder.create({
      data: {
        orderNumber: `CAK-${Date.now().toString(36).toUpperCase()}`,
        branchId: params.input.branchId,
        customerId: params.input.customerId,
        cakeDescription: params.input.cakeDescription,
        sizeLabel: params.input.sizeLabel,
        flavour: params.input.flavour,
        decorationNotes: params.input.decorationNotes,
        customMessage: params.input.customMessage,
        collectionAt: new Date(params.input.collectionAt),
        isDelivery: params.input.isDelivery,
        deliveryAddress: params.input.deliveryAddress,
        totalMinor: BigInt(params.input.totalMinor),
        advanceDepositMinor: BigInt(params.input.advanceDepositMinor),
        paidTotalMinor: BigInt(params.input.advanceDepositMinor),
        status: 'CONFIRMED',
        createdById: params.actorUserId,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'BAKERY.CUSTOM_CAKE_CREATED',
        entityType: 'CustomCakeOrder',
        entityId: order.id,
        metadata: {
          orderNumber: order.orderNumber,
          totalMinor: params.input.totalMinor,
          advanceDepositMinor: params.input.advanceDepositMinor,
        },
      },
    });
    return order;
  }

  async listCustomCakeOrders(db: TenantPrismaClient, branchId?: string, status?: string) {
    const orders = await db.customCakeOrder.findMany({
      where: {
        branchId: branchId || undefined,
        status: (status as never) || undefined,
      },
      orderBy: { collectionAt: 'asc' },
      take: 100,
    });
    const custIds = Array.from(new Set(orders.map((o) => o.customerId)));
    const customers = custIds.length
      ? await db.customer.findMany({ where: { id: { in: custIds } } })
      : [];
    const custMap = new Map(customers.map((c) => [c.id, c]));
    return orders.map((o) => ({
      ...o,
      customerName: custMap.get(o.customerId)?.name ?? o.customerId,
      customerPhone: custMap.get(o.customerId)?.phone ?? '',
      balanceDueMinor: Number(o.totalMinor - o.paidTotalMinor),
    }));
  }

  async updateCustomCakeOrder(params: {
    db: TenantPrismaClient;
    orderId: string;
    input: UpdateCustomCakeOrderInput;
    actorUserId: string;
  }) {
    const existing = await params.db.customCakeOrder.findUnique({ where: { id: params.orderId } });
    if (!existing) {
      throw new NotFoundException({ code: 'CAKE_ORDER_NOT_FOUND', message: 'Custom cake order not found' });
    }
    const addPay = BigInt(params.input.additionalPaymentMinor ?? 0);
    if (existing.paidTotalMinor + addPay > existing.totalMinor) {
      throw new BadRequestException({
        code: 'CAKE_OVERPAYMENT',
        message: 'Payment exceeds remaining custom cake balance.',
      });
    }
    return params.db.customCakeOrder.update({
      where: { id: existing.id },
      data: {
        status: params.input.status ?? existing.status,
        paidTotalMinor: existing.paidTotalMinor + addPay,
      },
    });
  }

  async getBakeryReports(db: TenantPrismaClient, branchId?: string) {
    const [batches, cakes] = await Promise.all([
      db.productionBatch.findMany({ where: { branchId: branchId || undefined } }),
      db.customCakeOrder.findMany({ where: { branchId: branchId || undefined } }),
    ]);

    let totalIngredientCostMinor = 0n;
    let totalPlannedScaled = 0n;
    let totalActualScaled = 0n;
    let totalLossScaled = 0n;

    for (const b of batches) {
      totalIngredientCostMinor += b.ingredientCostMinor;
      totalPlannedScaled += parseQuantityScaled(b.plannedQty.toString());
      totalActualScaled += parseQuantityScaled(b.actualQty.toString());
      totalLossScaled += parseQuantityScaled(b.lossQty.toString());
    }

    const yieldPct =
      totalPlannedScaled > 0n
        ? Number((totalActualScaled * 10000n) / totalPlannedScaled) / 100
        : 100;

    let cakeDepositsMinor = 0n;
    let cakeOutstandingMinor = 0n;
    for (const c of cakes) {
      if (c.status !== 'CANCELLED') {
        cakeDepositsMinor += c.paidTotalMinor;
        cakeOutstandingMinor += c.totalMinor - c.paidTotalMinor;
      }
    }

    return {
      totalBatches: batches.length,
      totalIngredientCostMinor: Number(totalIngredientCostMinor),
      totalActualUnitsProduced: Number(totalActualScaled) / 10000,
      totalLossUnits: Number(totalLossScaled) / 10000,
      averageYieldPct: yieldPct,
      upcomingCakeOrders: cakes.filter((c) => !['COLLECTED', 'CANCELLED'].includes(c.status)).length,
      cakePaidMinor: Number(cakeDepositsMinor),
      cakeOutstandingMinor: Number(cakeOutstandingMinor),
    };
  }

  /**
   * BAK-01 — Production Planner: scales BOM recipes against daily targets and checks
   * live warehouse ingredient availability WITHOUT deducting stock.
   */
  async planProductionRequirements(db: TenantPrismaClient, input: BakeryPlanRequestInput) {
    const variantIds = input.targets.map((t) => t.finishedVariantId);
    const recipes = await db.recipe.findMany({
      where: { variantId: { in: variantIds } },
      include: {
        variant: true,
        ingredients: { include: { ingredientVariant: true } },
      },
    });
    const recipeMap = new Map(recipes.map((r) => [r.variantId, r]));

    const requiredByIng = new Map<
      string,
      { variantId: string; name: string; sku: string; requiredScaled: bigint }
    >();

    for (const target of input.targets) {
      const rec = recipeMap.get(target.finishedVariantId);
      if (!rec) continue;
      const plannedScaled = parseQuantityScaled(target.plannedQtyDecimal);
      const yieldScaled = parseQuantityScaled(rec.yieldQty.toString()) || QUANTITY_SCALE;
      for (const ing of rec.ingredients) {
        const perYield = parseQuantityScaled(ing.quantityPerYield.toString());
        const needed = (plannedScaled * perYield) / yieldScaled;
        const curr = requiredByIng.get(ing.ingredientVariantId) ?? {
          variantId: ing.ingredientVariantId,
          name: ing.ingredientVariant.name,
          sku: ing.ingredientVariant.sku,
          requiredScaled: 0n,
        };
        curr.requiredScaled += needed;
        requiredByIng.set(ing.ingredientVariantId, curr);
      }
    }

    const ingIds = Array.from(requiredByIng.keys());
    const balances = ingIds.length
      ? await db.inventoryBalance.findMany({
          where: { warehouseId: input.warehouseId, variantId: { in: ingIds } },
        })
      : [];
    const balMap = new Map(balances.map((b) => [b.variantId, parseQuantityScaled(b.quantityOnHand.toString())]));

    const requirements = Array.from(requiredByIng.values()).map((r) => {
      const avail = balMap.get(r.variantId) ?? 0n;
      const shortage = r.requiredScaled > avail ? r.requiredScaled - avail : 0n;
      return {
        ingredientVariantId: r.variantId,
        sku: r.sku,
        name: r.name,
        requiredQty: Number(r.requiredScaled) / 10000,
        availableQty: Number(avail) / 10000,
        shortageQty: Number(shortage) / 10000,
        feasible: shortage === 0n,
      };
    });

    return {
      warehouseId: input.warehouseId,
      allIngredientsAvailable: requirements.every((r) => r.feasible),
      requirements,
    };
  }

  /** BAK-04 — Outlet / Leftover & Near-Expiry Bakery Batch Stock */
  async listLeftoverAndExpiringStock(db: TenantPrismaClient, warehouseId?: string) {
    const prodBatches = await db.productionBatch.findMany({
      where: { warehouseId: warehouseId || undefined },
      select: { batchNumber: true },
      take: 200,
      orderBy: { createdAt: 'desc' },
    });
    const batchNums = prodBatches.map((b) => b.batchNumber);
    if (batchNums.length === 0) return [];
    const invBatches = await db.inventoryBatch.findMany({
      where: {
        warehouseId: warehouseId || undefined,
        batchNumber: { in: batchNums },
      },
      include: { variant: true },
      orderBy: { expiryDate: 'asc' },
    });
    const now = Date.now();
    return serializeSafeJson(
      invBatches.map((b) => ({
        id: b.id,
        batchNumber: b.batchNumber,
        variantId: b.variantId,
        variantName: b.variant.name,
        sku: b.variant.sku,
        quantityOnHand: Number(b.quantityOnHand.toString()),
        mfgDate: b.mfgDate,
        expiryDate: b.expiryDate,
        isExpired: b.expiryDate ? b.expiryDate.getTime() <= now : false,
        hoursToExpiry: b.expiryDate ? Math.round((b.expiryDate.getTime() - now) / 3_600_000) : null,
      })),
    );
  }
}
