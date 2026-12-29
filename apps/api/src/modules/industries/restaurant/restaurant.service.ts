import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { KitchenStation, TenantPrismaClient } from '@nexora/db-tenant';
import {
  allocateProportionally,
  calculateSaleTotals,
  formatQuantityScaled,
  multiplyMinorByQuantity,
  parseQuantityScaled,
  QUANTITY_SCALE,
} from '@nexora/money';
import { hasAllPermissions, PERMISSIONS } from '@nexora/permissions';
import { renderKitchenTicketHtml } from '@nexora/printing';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import type {
  AddRestaurantOrderItemsInput,
  CreateReservationInput,
  CreateRestaurantOrderInput,
  DispatchKotInput,
  ManagerApprovalInput,
  MergeRestaurantOrdersInput,
  UpdateKotStatusInput,
  UpdateReservationStatusInput,
} from '@nexora/validation';
import { CryptoService } from '../../../common/crypto/crypto.service';
import { serializeSafeJson } from '../../../common/filters/global-exception.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { InventoryService } from '../../inventory/inventory.service';
import { RestaurantKdsGateway } from './restaurant-kds.gateway';

@Injectable()
export class RestaurantService {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly inventoryService: InventoryService,
    private readonly kdsGateway: RestaurantKdsGateway,
    private readonly crypto: CryptoService,
  ) {}

  async getFloorPlan(db: TenantPrismaClient, branchId: string) {
    const areas = await db.diningArea.findMany({
      where: { branchId, isActive: true },
      orderBy: { sortOrder: 'asc' },
      include: {
        tables: {
          where: { isActive: true },
          orderBy: [{ posY: 'asc' }, { posX: 'asc' }, { code: 'asc' }],
          include: {
            orders: {
              where: { status: { in: ['OPEN', 'BILLED'] } },
              include: {
                waiter: { select: { id: true, fullName: true } },
                items: {
                  where: { isCancelled: false },
                  include: { modifiers: true },
                },
                kitchenTickets: { orderBy: { dispatchedAt: 'desc' } },
              },
              take: 1,
            },
          },
        },
      },
    });
    return serializeSafeJson(areas);
  }

  async createOrder(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    input: CreateRestaurantOrderInput;
  }) {
    const settings = await params.db.tenantSettings.findFirst();
    const variantIds = Array.from(new Set(params.input.items.map((i) => i.variantId)));
    const variants = await params.db.productVariant.findMany({
      where: { id: { in: variantIds }, isActive: true },
      include: { product: true },
    });
    const variantMap = new Map(variants.map((v) => [v.id, v]));

    const modifierIds = Array.from(new Set(params.input.items.flatMap((i) => i.modifierIds)));
    const modifiers = modifierIds.length
      ? await params.db.menuModifier.findMany({
          where: { id: { in: modifierIds }, isActive: true },
        })
      : [];
    const modifierMap = new Map(modifiers.map((m) => [m.id, m]));

    if (params.input.orderType === 'DINE_IN' && !params.input.tableId) {
      throw new BadRequestException({
        code: 'TABLE_REQUIRED',
        message: 'A dining table must be selected for dine-in orders',
      });
    }

    const orderNumber = `ORD-${Date.now().toString().slice(-7)}-${Math.floor(Math.random() * 90 + 10)}`;

    const created = await params.db.$transaction(async (tx) => {
      if (params.input.tableId) {
        const table = await tx.restaurantTable.findUnique({
          where: { id: params.input.tableId },
        });
        if (!table || table.branchId !== params.input.branchId) {
          throw new NotFoundException({ code: 'TABLE_NOT_FOUND', message: 'Table not found' });
        }
        if (table.status === 'OCCUPIED') {
          throw new ConflictException({
            code: 'TABLE_ALREADY_OCCUPIED',
            message: `Table ${table.code} already has an active open order`,
          });
        }
        await tx.restaurantTable.update({
          where: { id: table.id },
          data: { status: 'OCCUPIED', version: { increment: 1 } },
        });
      }

      const order = await tx.restaurantOrder.create({
        data: {
          orderNumber,
          branchId: params.input.branchId,
          orderType: params.input.orderType,
          tableId: params.input.tableId,
          waiterId: params.user.id,
          guestCount: params.input.guestCount,
          serviceChargeBps:
            params.input.orderType === 'DINE_IN' ? (settings?.defaultServiceChargeBps ?? 0) : 0,
          notes: params.input.notes,
          items: {
            create: params.input.items.map((item) => {
              const variant = variantMap.get(item.variantId);
              if (!variant || !variant.product.isAvailable) {
                throw new BadRequestException({
                  code: 'MENU_ITEM_UNAVAILABLE',
                  message: `Menu item ${variant?.name ?? item.variantId} is currently unavailable`,
                });
              }
              const itemModifiers = item.modifierIds
                .map((id) => modifierMap.get(id))
                .filter((m): m is NonNullable<typeof m> => Boolean(m));
              const modifierTotal = itemModifiers.reduce(
                (sum, m) => sum + m.priceDeltaMinor,
                0n,
              );
              return {
                variantId: variant.id,
                itemNameSnapshot: variant.name,
                quantity: item.quantityDecimal,
                unitPriceMinor: variant.sellingPriceMinor + modifierTotal,
                courseNo: item.courseNo,
                preparationNotes: item.preparationNotes,
                modifiers: {
                  create: itemModifiers.map((m) => ({
                    modifierId: m.id,
                    nameSnapshot: m.name,
                    priceDeltaMinor: m.priceDeltaMinor,
                  })),
                },
              };
            }),
          },
        },
        include: {
          table: true,
          waiter: { select: { fullName: true } },
          items: { include: { modifiers: true } },
        },
      });

      await tx.auditEvent.create({
        data: {
          actorUserId: params.user.id,
          action: 'RESTAURANT.ORDER_CREATED',
          entityType: 'RestaurantOrder',
          entityId: order.id,
          metadata: { orderNumber, orderType: order.orderType, tableId: order.tableId },
        },
      });

      return order;
    });

    if (created.table) {
      this.kdsGateway.emitTableUpdated(params.tenant.tenantId, params.input.branchId, {
        tableId: created.table.id,
        status: 'OCCUPIED',
        orderId: created.id,
      });
    }

    return serializeSafeJson(created);
  }

  /**
   * Optimistically version-checked order update preventing two waiters from
   * silently overwriting concurrent edits on the same open table order.
   */
  async addOrderItems(params: {
    db: TenantPrismaClient;
    orderId: string;
    user: AuthenticatedUser;
    input: AddRestaurantOrderItemsInput;
  }) {
    const order = await params.db.restaurantOrder.findUnique({ where: { id: params.orderId } });
    if (!order || order.status !== 'OPEN') {
      throw new NotFoundException({ code: 'ORDER_NOT_OPEN', message: 'Open restaurant order not found' });
    }
    if (order.version !== params.input.expectedVersion) {
      throw new ConflictException({
        code: 'CONCURRENT_ORDER_MODIFICATION',
        message:
          'This table order was updated by another staff member. Refresh and verify items before saving.',
      });
    }

    const variantIds = Array.from(new Set(params.input.items.map((i) => i.variantId)));
    const variants = await params.db.productVariant.findMany({
      where: { id: { in: variantIds }, isActive: true },
      include: { product: true },
    });
    const variantMap = new Map(variants.map((v) => [v.id, v]));

    const modifierIds = Array.from(new Set(params.input.items.flatMap((i) => i.modifierIds)));
    const modifiers = modifierIds.length
      ? await params.db.menuModifier.findMany({ where: { id: { in: modifierIds }, isActive: true } })
      : [];
    const modifierMap = new Map(modifiers.map((m) => [m.id, m]));

    const updated = await params.db.$transaction(async (tx) => {
      const versionGuard = await tx.restaurantOrder.updateMany({
        where: { id: order.id, version: params.input.expectedVersion, status: 'OPEN' },
        data: { version: { increment: 1 } },
      });
      if (versionGuard.count === 0) {
        throw new ConflictException({
          code: 'CONCURRENT_ORDER_MODIFICATION',
          message: 'Concurrent edit conflict detected on this order',
        });
      }

      for (const item of params.input.items) {
        const variant = variantMap.get(item.variantId);
        if (!variant || !variant.product.isAvailable) {
          throw new BadRequestException({
            code: 'MENU_ITEM_UNAVAILABLE',
            message: `Menu item ${variant?.name ?? item.variantId} is unavailable`,
          });
        }
        const itemModifiers = item.modifierIds
          .map((id) => modifierMap.get(id))
          .filter((m): m is NonNullable<typeof m> => Boolean(m));
        const modifierTotal = itemModifiers.reduce((sum, m) => sum + m.priceDeltaMinor, 0n);

        await tx.restaurantOrderItem.create({
          data: {
            orderId: order.id,
            variantId: variant.id,
            itemNameSnapshot: variant.name,
            quantity: item.quantityDecimal,
            unitPriceMinor: variant.sellingPriceMinor + modifierTotal,
            courseNo: item.courseNo,
            preparationNotes: item.preparationNotes,
            modifiers: {
              create: itemModifiers.map((m) => ({
                modifierId: m.id,
                nameSnapshot: m.name,
                priceDeltaMinor: m.priceDeltaMinor,
              })),
            },
          },
        });
      }

      return tx.restaurantOrder.findUniqueOrThrow({
        where: { id: order.id },
        include: {
          table: true,
          items: { include: { modifiers: true } },
          kitchenTickets: true,
        },
      });
    });

    return serializeSafeJson(updated);
  }

  async transferTable(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    orderId: string;
    targetTableId: string;
    expectedVersion: number;
    actorUserId: string;
  }) {
    const order = await params.db.restaurantOrder.findUnique({ where: { id: params.orderId } });
    if (!order || order.status !== 'OPEN' || !order.tableId) {
      throw new BadRequestException({ code: 'INVALID_TRANSFER', message: 'Open dine-in order required' });
    }
    if (order.version !== params.expectedVersion) {
      throw new ConflictException({
        code: 'CONCURRENT_ORDER_MODIFICATION',
        message: 'Order was modified concurrently; refresh before transferring table',
      });
    }

    const updated = await params.db.$transaction(async (tx) => {
      const targetTable = await tx.restaurantTable.findUnique({
        where: { id: params.targetTableId },
      });
      if (!targetTable || targetTable.branchId !== order.branchId) {
        throw new NotFoundException({ code: 'TARGET_TABLE_NOT_FOUND', message: 'Target table not found' });
      }
      if (targetTable.status !== 'AVAILABLE') {
        throw new ConflictException({
          code: 'TARGET_TABLE_OCCUPIED',
          message: `Table ${targetTable.code} is not available`,
        });
      }

      await tx.restaurantTable.update({
        where: { id: order.tableId! },
        data: { status: 'AVAILABLE', version: { increment: 1 } },
      });
      await tx.restaurantTable.update({
        where: { id: targetTable.id },
        data: { status: 'OCCUPIED', version: { increment: 1 } },
      });

      const nextOrder = await tx.restaurantOrder.update({
        where: { id: order.id },
        data: { tableId: targetTable.id, version: { increment: 1 } },
        include: { table: true },
      });

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'RESTAURANT.TABLE_TRANSFERRED',
          entityType: 'RestaurantOrder',
          entityId: order.id,
          metadata: { fromTableId: order.tableId, toTableId: targetTable.id },
        },
      });
      return nextOrder;
    });

    this.kdsGateway.emitTableUpdated(params.tenant.tenantId, order.branchId, {
      orderId: order.id,
      fromTableId: order.tableId,
      toTableId: params.targetTableId,
    });

    return serializeSafeJson(updated);
  }

  /**
   * Idempotent KOT / BOT Dispatcher:
   * - Prevents duplicate KOT generation on waiter retries via IdempotencyService
   * - Sends only unsent delta items (`kotSent = false`) grouped by kitchen station (KITCHEN, BAR, etc.)
   * - Respects tenant's ingredientDeductionPolicy (deducts on prep ONLY if configured ON_KITCHEN_PREP)
   * - Broadcasts live tickets to Socket.IO KDS room
   */
  async dispatchKot(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    orderId: string;
    warehouseId?: string;
    user: AuthenticatedUser;
    input: DispatchKotInput;
  }) {
    return this.idempotency.execute({
      db: params.db,
      scope: `RESTAURANT_KOT:${params.orderId}`,
      key: params.input.idempotencyKey,
      payload: { orderId: params.orderId, notes: params.input.notes },
      handler: async () => {
        const order = await params.db.restaurantOrder.findUnique({
          where: { id: params.orderId },
          include: {
            table: true,
            waiter: { select: { fullName: true } },
            items: {
              where: { kotSent: false, isCancelled: false },
              include: {
                modifiers: true,
                variant: {
                  include: {
                    product: true,
                    recipe: { include: { ingredients: true } },
                  },
                },
              },
            },
          },
        });

        if (!order || order.status !== 'OPEN') {
          throw new NotFoundException({ code: 'ORDER_NOT_OPEN', message: 'Open order not found' });
        }
        if (order.items.length === 0) {
          throw new BadRequestException({
            code: 'NO_UNSENT_ITEMS',
            message: 'All active order items have already been dispatched to the kitchen',
          });
        }

        const settings = await params.db.tenantSettings.findFirst();
        const byStation = new Map<KitchenStation, typeof order.items>();
        for (const item of order.items) {
          const station: KitchenStation = item.variant.product.kitchenStation ?? 'KITCHEN';
          const bucket = byStation.get(station) ?? [];
          bucket.push(item);
          byStation.set(station, bucket);
        }

        const createdTickets = await params.db.$transaction(async (tx) => {
          const tickets = [];
          let seq = 0;

          for (const [station, stationItems] of byStation.entries()) {
            seq += 1;
            const prefix = station === 'BAR' ? 'BOT' : 'KOT';
            const ticketNumber = `${prefix}-${Date.now().toString().slice(-6)}-${seq}`;
            const ticketKey = `${params.input.idempotencyKey}:${station}`;

            const ticket = await tx.kitchenTicket.create({
              data: {
                ticketNumber,
                idempotencyKey: ticketKey,
                branchId: order.branchId,
                orderId: order.id,
                station,
                status: 'PENDING',
                notes: params.input.notes,
                dispatchedById: params.user.id,
                items: {
                  create: stationItems.map((si) => ({
                    orderItemId: si.id,
                    quantity: si.quantity,
                  })),
                },
              },
              include: {
                items: {
                  include: {
                    orderItem: { include: { modifiers: true } },
                  },
                },
              },
            });

            await tx.restaurantOrderItem.updateMany({
              where: { id: { in: stationItems.map((si) => si.id) } },
              data: { kotSent: true },
            });

            // Single-deduction ingredient policy: only deduct here if configured ON_KITCHEN_PREP
            if (settings?.ingredientDeductionPolicy === 'ON_KITCHEN_PREP' && params.warehouseId) {
              for (const si of stationItems) {
                if (si.variant.recipe) {
                  const qtyScaled = parseQuantityScaled(si.quantity.toString());
                  const yieldScaled = parseQuantityScaled(si.variant.recipe.yieldQty.toString());
                  for (const ing of si.variant.recipe.ingredients) {
                    const perYield = parseQuantityScaled(ing.quantityPerYield.toString());
                    const needed = (qtyScaled * perYield) / (yieldScaled || QUANTITY_SCALE);
                    if (needed > 0n) {
                      await this.inventoryService.applyStockDeltaTx({
                        tx,
                        warehouseId: params.warehouseId,
                        variantId: ing.ingredientVariantId,
                        quantityDeltaDecimal: `-${formatQuantityScaled(needed)}`,
                        movementType: 'RECIPE_CONSUMPTION',
                        allowNegativeStock: settings.allowNegativeStock,
                        referenceType: 'KitchenTicket',
                        referenceId: ticket.id,
                        notes: `Prep consumption ${ticketNumber}`,
                        actorUserId: params.user.id,
                      });
                    }
                  }
                }
              }
            }

            const printableHtml = renderKitchenTicketHtml({
              ticketNumber,
              orderNumber: order.orderNumber,
              station,
              orderType: order.orderType,
              tableLabel: order.table?.code,
              waiterName: order.waiter.fullName,
              issuedAtUtc: ticket.dispatchedAt.toISOString(),
              isCancellation: false,
              isDemo: params.tenant.isDemo,
              items: stationItems.map((si) => ({
                name: si.itemNameSnapshot,
                quantityDecimal: si.quantity.toString(),
                courseNo: si.courseNo,
                modifiers: si.modifiers.map((m) => m.nameSnapshot),
                preparationNotes: si.preparationNotes ?? undefined,
              })),
            });

            await tx.printJob.create({
              data: {
                jobType: prefix,
                printerProfile: `STATION_${station}`,
                payload: { ticketId: ticket.id, ticketNumber, html: printableHtml },
              },
            });

            tickets.push({ ...ticket, printableHtml });
          }

          await tx.restaurantOrder.update({
            where: { id: order.id },
            data: { version: { increment: 1 } },
          });

          return tickets;
        });

        const safeTickets = serializeSafeJson(createdTickets);
        for (const t of safeTickets) {
          this.kdsGateway.emitKotDispatched(params.tenant.tenantId, order.branchId, t);
        }
        return safeTickets;
      },
    });
  }

  async listKdsQueue(db: TenantPrismaClient, branchId: string, station?: KitchenStation) {
    const tickets = await db.kitchenTicket.findMany({
      where: {
        branchId,
        ...(station ? { station } : {}),
        status: { in: ['PENDING', 'PREPARING', 'READY'] },
      },
      include: {
        order: {
          select: {
            orderNumber: true,
            orderType: true,
            table: { select: { code: true, name: true } },
            waiter: { select: { fullName: true } },
          },
        },
        items: {
          include: {
            orderItem: {
              include: { modifiers: true },
            },
          },
        },
      },
      orderBy: { dispatchedAt: 'asc' },
    });
    return serializeSafeJson(tickets);
  }

  async updateKotStatus(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    ticketId: string;
    user: AuthenticatedUser;
    input: UpdateKotStatusInput;
  }) {
    const ticket = await params.db.kitchenTicket.findUnique({ where: { id: params.ticketId } });
    if (!ticket) {
      throw new NotFoundException({ code: 'KOT_NOT_FOUND', message: 'Kitchen ticket not found' });
    }

    if (params.input.status === 'CANCELLED') {
      if (
        !hasAllPermissions(params.user.permissions, [PERMISSIONS.RESTAURANT_KOT_CANCEL_APPROVE])
      ) {
        throw new ForbiddenException({
          code: 'KOT_CANCEL_APPROVAL_REQUIRED',
          message: 'Manager approval permission is required to cancel a dispatched kitchen ticket',
        });
      }
    }

    const now = new Date();
    const updated = await params.db.kitchenTicket.update({
      where: { id: ticket.id },
      data: {
        status: params.input.status,
        startedAt: params.input.status === 'PREPARING' ? now : ticket.startedAt,
        readyAt: params.input.status === 'READY' ? now : ticket.readyAt,
        servedAt: params.input.status === 'SERVED' ? now : ticket.servedAt,
        cancelledAt: params.input.status === 'CANCELLED' ? now : ticket.cancelledAt,
        notes: params.input.cancellationReason
          ? `${ticket.notes ?? ''} [CANCELLED: ${params.input.cancellationReason}]`.trim()
          : ticket.notes,
      },
      include: {
        order: { select: { orderNumber: true, table: { select: { code: true } } } },
        items: { include: { orderItem: true } },
      },
    });

    const safe = serializeSafeJson(updated);
    this.kdsGateway.emitKotStatusUpdated(params.tenant.tenantId, ticket.branchId, safe);
    return safe;
  }

  /**
   * Computes exact split-bill shares (by equal parts or selected items) using
   * @nexora/money proportional remainder allocation so shares sum to 100% of bill.
   */
  async previewBillSplit(params: {
    db: TenantPrismaClient;
    orderId: string;
    mode: 'BY_ITEMS' | 'BY_EQUAL_PARTS';
    partCount?: number;
    itemSplits?: Array<{ orderItemId: string; quantityDecimal: string }>;
  }) {
    const order = await params.db.restaurantOrder.findUnique({
      where: { id: params.orderId },
      include: {
        items: {
          where: { isCancelled: false },
          include: { variant: { include: { product: { include: { taxRule: true } } } } },
        },
      },
    });
    if (!order) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found' });
    }

    const fullTotals = calculateSaleTotals({
      lines: order.items.map((item) => ({
        lineId: item.id,
        unitPriceMinor: Number(item.unitPriceMinor),
        quantityDecimal: item.quantity.toString(),
        tax: item.variant.product.taxRule
          ? {
              rateBps: item.variant.product.taxRule.rateBps,
              isInclusive: item.variant.product.taxRule.isInclusive,
            }
          : { rateBps: 0, isInclusive: false },
      })),
      serviceChargeBps: order.serviceChargeBps,
    });

    if (params.mode === 'BY_EQUAL_PARTS') {
      const parts = params.partCount ?? 2;
      const allocated = allocateProportionally(
        BigInt(fullTotals.grandTotalMinor),
        Array.from({ length: parts }, () => 1n),
      );
      return {
        orderId: order.id,
        mode: 'BY_EQUAL_PARTS',
        grandTotalMinor: fullTotals.grandTotalMinor,
        shares: allocated.map((amt, idx) => ({
          shareIndex: idx + 1,
          amountMinor: Number(amt),
        })),
      };
    }

    const itemMap = new Map(order.items.map((i) => [i.id, i]));
    const selectedLines = (params.itemSplits ?? []).map((sel) => {
      const found = itemMap.get(sel.orderItemId);
      if (!found) {
        throw new BadRequestException({
          code: 'ITEM_NOT_IN_ORDER',
          message: `Order item ${sel.orderItemId} not found`,
        });
      }
      return {
        lineId: found.id,
        unitPriceMinor: Number(found.unitPriceMinor),
        quantityDecimal: sel.quantityDecimal,
        tax: found.variant.product.taxRule
          ? {
              rateBps: found.variant.product.taxRule.rateBps,
              isInclusive: found.variant.product.taxRule.isInclusive,
            }
          : { rateBps: 0, isInclusive: false },
      };
    });

    const splitTotals = calculateSaleTotals({
      lines: selectedLines,
      serviceChargeBps: order.serviceChargeBps,
    });

    return {
      orderId: order.id,
      mode: 'BY_ITEMS',
      fullOrderGrandTotalMinor: fullTotals.grandTotalMinor,
      selectedSplitTotals: splitTotals,
      remainingMinor: fullTotals.grandTotalMinor - splitTotals.grandTotalMinor,
    };
  }

  async listRecipes(db: TenantPrismaClient) {
    const recipes = await db.recipe.findMany({
      include: {
        variant: { select: { id: true, sku: true, name: true, sellingPriceMinor: true } },
        ingredients: {
          include: {
            ingredientVariant: {
              select: { id: true, sku: true, name: true, costMinor: true },
            },
          },
        },
      },
    });

    const withCosts = recipes.map((r) => {
      let totalIngredientCost = 0n;
      for (const ing of r.ingredients) {
        totalIngredientCost += multiplyMinorByQuantity(
          Number(ing.ingredientVariant.costMinor),
          ing.quantityPerYield.toString(),
        );
      }
      const sellingPrice = Number(r.variant.sellingPriceMinor);
      const costNum = Number(totalIngredientCost);
      const grossMarginMinor = sellingPrice - costNum;
      return {
        ...r,
        calculatedRecipeCostMinor: costNum,
        grossMarginMinor,
      };
    });

    return serializeSafeJson(withCosts);
  }

  async recordWastage(params: {
    db: TenantPrismaClient;
    branchId: string;
    warehouseId: string;
    variantId: string;
    quantityDecimal: string;
    reason: string;
    actorUserId: string;
  }) {
    const variant = await params.db.productVariant.findUnique({
      where: { id: params.variantId },
    });
    if (!variant) {
      throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Item not found' });
    }
    const settings = await params.db.tenantSettings.findFirst();

    const wastage = await params.db.$transaction(async (tx) => {
      const stock = await this.inventoryService.applyStockDeltaTx({
        tx,
        warehouseId: params.warehouseId,
        variantId: params.variantId,
        quantityDeltaDecimal: `-${params.quantityDecimal}`,
        movementType: 'WASTAGE',
        allowNegativeStock: settings?.allowNegativeStock ?? false,
        referenceType: 'FoodWastage',
        notes: params.reason,
        actorUserId: params.actorUserId,
      });

      const costMinor = multiplyMinorByQuantity(stock.weightedAvgCostMinor, params.quantityDecimal);
      return tx.foodWastage.create({
        data: {
          branchId: params.branchId,
          variantId: params.variantId,
          quantity: params.quantityDecimal,
          costMinor,
          reason: params.reason,
          recordedById: params.actorUserId,
        },
      });
    });

    return serializeSafeJson(wastage);
  }

  /**
   * Atomically merges an open source table/order into a target open order with
   * optimistic concurrency checks on BOTH orders, preserving immutable history
   * (never deletes orders/tickets) and releasing the source table cleanly.
   */
  async mergeOrders(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    input: MergeRestaurantOrdersInput;
    actorUserId: string;
  }) {
    if (params.input.sourceOrderId === params.input.targetOrderId) {
      throw new BadRequestException({
        code: 'SAME_ORDER_MERGE',
        message: 'Source and target orders must be different',
      });
    }

    const result = await params.db.$transaction(async (tx) => {
      const [source, target] = await Promise.all([
        tx.restaurantOrder.findUnique({ where: { id: params.input.sourceOrderId } }),
        tx.restaurantOrder.findUnique({ where: { id: params.input.targetOrderId } }),
      ]);

      if (!source || source.status !== 'OPEN' || !target || target.status !== 'OPEN') {
        throw new BadRequestException({
          code: 'ORDERS_NOT_OPEN',
          message: 'Both source and target orders must be open to merge',
        });
      }
      if (source.branchId !== target.branchId) {
        throw new BadRequestException({
          code: 'CROSS_BRANCH_MERGE_FORBIDDEN',
          message: 'Cannot merge orders from different branches',
        });
      }

      const srcGuard = await tx.restaurantOrder.updateMany({
        where: {
          id: source.id,
          status: 'OPEN',
          version: params.input.sourceExpectedVersion,
        },
        data: {
          status: 'CANCELLED',
          mergedIntoOrderId: target.id,
          closedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (srcGuard.count === 0) {
        throw new ConflictException({
          code: 'CONCURRENT_ORDER_MODIFICATION',
          message: 'Source order changed concurrently; refresh before merging',
        });
      }

      const tgtGuard = await tx.restaurantOrder.updateMany({
        where: {
          id: target.id,
          status: 'OPEN',
          version: params.input.targetExpectedVersion,
        },
        data: {
          guestCount: { increment: source.guestCount },
          version: { increment: 1 },
        },
      });
      if (tgtGuard.count === 0) {
        throw new ConflictException({
          code: 'CONCURRENT_ORDER_MODIFICATION',
          message: 'Target order changed concurrently; refresh before merging',
        });
      }

      await tx.restaurantOrderItem.updateMany({
        where: { orderId: source.id, isCancelled: false },
        data: { orderId: target.id },
      });
      await tx.kitchenTicket.updateMany({
        where: { orderId: source.id },
        data: { orderId: target.id },
      });

      if (source.tableId && source.tableId !== target.tableId) {
        await tx.restaurantTable.update({
          where: { id: source.tableId },
          data: { status: 'AVAILABLE', version: { increment: 1 } },
        });
      }

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'RESTAURANT.ORDERS_MERGED',
          entityType: 'RestaurantOrder',
          entityId: target.id,
          metadata: {
            sourceOrderId: source.id,
            sourceOrderNumber: source.orderNumber,
            targetOrderNumber: target.orderNumber,
          },
        },
      });

      return tx.restaurantOrder.findUniqueOrThrow({
        where: { id: target.id },
        include: {
          table: true,
          waiter: { select: { fullName: true } },
          items: { where: { isCancelled: false }, include: { modifiers: true } },
          kitchenTickets: true,
        },
      });
    });

    this.kdsGateway.emitTableUpdated(params.tenant.tenantId, result.branchId, {
      mergedIntoOrderId: result.id,
    });
    return serializeSafeJson(result);
  }

  // --- Table Reservations & Conflict Prevention ---

  async listReservations(db: TenantPrismaClient, branchId: string, dateIso?: string) {
    let dateFilter = {};
    if (dateIso) {
      const start = new Date(`${dateIso.slice(0, 10)}T00:00:00.000Z`);
      const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
      dateFilter = { reservedFrom: { gte: start, lt: end } };
    }

    const items = await db.tableReservation.findMany({
      where: { branchId, ...dateFilter },
      include: {
        table: { select: { id: true, code: true, name: true, capacity: true } },
      },
      orderBy: { reservedFrom: 'asc' },
      take: 200,
    });
    return serializeSafeJson(items);
  }

  async createReservation(params: {
    db: TenantPrismaClient;
    input: CreateReservationInput;
    actorUserId: string;
  }) {
    const from = new Date(params.input.reservedFrom);
    const to = new Date(params.input.reservedTo);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
      throw new BadRequestException({
        code: 'INVALID_RESERVATION_WINDOW',
        message: 'Reservation end time must be after start time',
      });
    }

    const created = await params.db.$transaction(async (tx) => {
      const table = await tx.restaurantTable.findUnique({ where: { id: params.input.tableId } });
      if (!table || table.branchId !== params.input.branchId || !table.isActive) {
        throw new NotFoundException({ code: 'TABLE_NOT_FOUND', message: 'Table not found' });
      }
      if (params.input.partySize > table.capacity) {
        throw new BadRequestException({
          code: 'PARTY_EXCEEDS_CAPACITY',
          message: `Party size (${params.input.partySize}) exceeds table ${table.code} capacity (${table.capacity})`,
        });
      }

      // Overlap check inside transaction prevents double-booking the same table
      const conflict = await tx.tableReservation.findFirst({
        where: {
          tableId: table.id,
          isWaitlisted: false,
          status: { in: ['CONFIRMED', 'SEATED'] },
          reservedFrom: { lt: to },
          reservedTo: { gt: from },
        },
      });
      if (conflict && !params.input.allowWaitlist) {
        throw new ConflictException({
          code: 'RESERVATION_CONFLICT',
          message: `Table ${table.code} already has an overlapping reservation for ${conflict.guestName}`,
        });
      }

      const reservation = await tx.tableReservation.create({
        data: {
          branchId: params.input.branchId,
          tableId: table.id,
          guestName: params.input.guestName,
          guestPhone: params.input.guestPhone,
          partySize: params.input.partySize,
          reservedFrom: from,
          reservedTo: to,
          isWaitlisted: Boolean(conflict && params.input.allowWaitlist),
          notes: params.input.notes,
          createdById: params.actorUserId,
        },
        include: {
          table: { select: { id: true, code: true, name: true, capacity: true } },
        },
      });

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'RESTAURANT.RESERVATION_CREATED',
          entityType: 'TableReservation',
          entityId: reservation.id,
          metadata: {
            tableCode: table.code,
            guestName: reservation.guestName,
            reservedFrom: from.toISOString(),
            reservedTo: to.toISOString(),
          },
        },
      });
      return reservation;
    });

    return serializeSafeJson(created);
  }

  // --- REST-05: Takeaway & Delivery Channel Fulfillment ---

  async listChannelOrders(db: TenantPrismaClient, branchId: string) {
    const orders = await db.restaurantOrder.findMany({
      where: {
        branchId,
        orderType: { in: ['TAKEAWAY', 'DELIVERY'] },
      },
      include: {
        items: true,
        waiter: { select: { fullName: true } },
      },
      orderBy: { openedAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(orders);
  }

  async updateOrderFulfillment(params: {
    db: TenantPrismaClient;
    orderId: string;
    fulfillmentStatus: 'RECEIVED' | 'PACKING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'PICKED_UP';
    deliveryAddress?: string;
    customerContact?: string;
    actorUserId: string;
  }) {
    const existing = await params.db.restaurantOrder.findUnique({ where: { id: params.orderId } });
    if (!existing) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Restaurant order not found' });
    }
    const updated = await params.db.restaurantOrder.update({
      where: { id: existing.id },
      data: {
        fulfillmentStatus: params.fulfillmentStatus,
        deliveryAddress: params.deliveryAddress ?? existing.deliveryAddress,
        customerContact: params.customerContact ?? existing.customerContact,
        version: { increment: 1 },
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'RESTAURANT.FULFILLMENT_UPDATED',
        entityType: 'RestaurantOrder',
        entityId: updated.id,
        metadata: {
          orderNumber: updated.orderNumber,
          orderType: updated.orderType,
          fulfillmentStatus: params.fulfillmentStatus,
        },
      },
    });
    return serializeSafeJson(updated);
  }

  async updateReservationStatus(params: {
    db: TenantPrismaClient;
    reservationId: string;
    input: UpdateReservationStatusInput;
    actorUserId: string;
  }) {
    const existing = await params.db.tableReservation.findUnique({
      where: { id: params.reservationId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: 'RESERVATION_NOT_FOUND',
        message: 'Reservation not found',
      });
    }

    const updated = await params.db.$transaction(async (tx) => {
      const next = await tx.tableReservation.update({
        where: { id: existing.id },
        data: { status: params.input.status },
        include: { table: { select: { id: true, code: true, name: true } } },
      });

      if (params.input.status === 'SEATED') {
        await tx.restaurantTable.update({
          where: { id: existing.tableId },
          data: { status: 'RESERVED', version: { increment: 1 } },
        });
      } else if (
        params.input.status === 'CANCELLED' ||
        params.input.status === 'NO_SHOW' ||
        params.input.status === 'COMPLETED'
      ) {
        await tx.restaurantTable.updateMany({
          where: { id: existing.tableId, status: 'RESERVED' },
          data: { status: 'AVAILABLE', version: { increment: 1 } },
        });
      }

      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'RESTAURANT.RESERVATION_STATUS_UPDATED',
          entityType: 'TableReservation',
          entityId: existing.id,
          metadata: { fromStatus: existing.status, toStatus: params.input.status },
        },
      });
      return next;
    });

    return serializeSafeJson(updated);
  }

  // --- Manager Approval Workflow ---

  async verifyManagerApproval(params: {
    db: TenantPrismaClient;
    branchId: string;
    input: ManagerApprovalInput;
    requestedByUserId: string;
  }) {
    const manager = await params.db.user.findUnique({
      where: { email: params.input.managerEmail.toLowerCase() },
      include: {
        roles: { include: { role: true } },
        branches: true,
      },
    });
    if (!manager || !manager.isActive) {
      throw new ForbiddenException({
        code: 'MANAGER_APPROVAL_DENIED',
        message: 'Invalid manager credentials',
      });
    }
    const branchIds = manager.branches.map((b) => b.branchId);
    if (!branchIds.includes(params.branchId)) {
      throw new ForbiddenException({
        code: 'MANAGER_BRANCH_MISMATCH',
        message: 'Approving manager is not assigned to this branch',
      });
    }

    const perms = manager.roles.flatMap((r) => r.role.permissions);
    const hasApprovalAuthority =
      hasAllPermissions(perms, [PERMISSIONS.RESTAURANT_KOT_CANCEL_APPROVE]) ||
      hasAllPermissions(perms, [PERMISSIONS.POS_PRICE_OVERRIDE]);
    if (!hasApprovalAuthority) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_APPROVAL_AUTHORITY',
        message: 'User does not hold manager approval authority',
      });
    }

    const passwordOk = await this.crypto.verifySecret(
      manager.passwordHash,
      params.input.passwordOrPin,
    );
    const pinOk =
      !passwordOk && manager.cashierPinHash
        ? await this.crypto.verifySecret(manager.cashierPinHash, params.input.passwordOrPin)
        : false;
    if (!passwordOk && !pinOk) {
      throw new ForbiddenException({
        code: 'MANAGER_APPROVAL_DENIED',
        message: 'Invalid manager password or PIN',
      });
    }

    const audit = await params.db.auditEvent.create({
      data: {
        actorUserId: manager.id,
        action: 'MANAGER.APPROVAL_GRANTED',
        entityType: 'ManagerApproval',
        metadata: {
          requestedByUserId: params.requestedByUserId,
          approvedAction: params.input.action,
          reason: params.input.reason,
        },
      },
    });

    return {
      approved: true,
      approvalAuditId: audit.id,
      approvedById: manager.id,
      managerName: manager.fullName,
      approvedAtUtc: audit.createdAt.toISOString(),
    };
  }

  // --- Restaurant Analytics Reports (Waiter Performance, Table Turnover, Kitchen Prep Times) ---

  async getWaiterPerformanceReport(
    db: TenantPrismaClient,
    branchId: string,
    fromStr?: string,
    toStr?: string,
  ) {
    const to = toStr ? new Date(toStr) : new Date();
    const from = fromStr ? new Date(fromStr) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);

    const orders = await db.restaurantOrder.findMany({
      where: { branchId, openedAt: { gte: from, lte: to } },
      include: {
        waiter: { select: { id: true, fullName: true, email: true } },
        sales: {
          where: { status: { in: ['COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED'] } },
          select: { grandTotalMinor: true },
        },
        _count: { select: { items: true } },
      },
    });

    const byWaiter = new Map<
      string,
      {
        waiterId: string;
        waiterName: string;
        ordersHandled: number;
        paidOrders: number;
        totalItems: number;
        grossSalesMinor: bigint;
        tipsMinor: bigint;
      }
    >();

    for (const o of orders) {
      const rec = byWaiter.get(o.waiterId) ?? {
        waiterId: o.waiterId,
        waiterName: o.waiter.fullName,
        ordersHandled: 0,
        paidOrders: 0,
        totalItems: 0,
        grossSalesMinor: 0n,
        tipsMinor: 0n,
      };
      rec.ordersHandled += 1;
      if (o.status === 'PAID') rec.paidOrders += 1;
      rec.totalItems += o._count.items;
      rec.tipsMinor += o.tipMinor;
      for (const s of o.sales) {
        rec.grossSalesMinor += s.grandTotalMinor;
      }
      byWaiter.set(o.waiterId, rec);
    }

    const waiters = Array.from(byWaiter.values()).map((w) => ({
      ...w,
      averageBillMinor:
        w.paidOrders > 0 ? Number(w.grossSalesMinor / BigInt(w.paidOrders)) : 0,
    }));

    return serializeSafeJson({
      period: { fromUtc: from.toISOString(), toUtc: to.toISOString() },
      waiters: waiters.sort((a, b) => Number(b.grossSalesMinor - a.grossSalesMinor)),
    });
  }

  async getTableTurnoverReport(
    db: TenantPrismaClient,
    branchId: string,
    fromStr?: string,
    toStr?: string,
  ) {
    const to = toStr ? new Date(toStr) : new Date();
    const from = fromStr ? new Date(fromStr) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);

    const tables = await db.restaurantTable.findMany({
      where: { branchId, isActive: true },
      include: {
        diningArea: { select: { name: true } },
        orders: {
          where: { status: 'PAID', openedAt: { gte: from, lte: to } },
          include: {
            sales: {
              where: { status: { in: ['COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED'] } },
              select: { grandTotalMinor: true },
            },
          },
        },
      },
      orderBy: { code: 'asc' },
    });

    const rows = tables.map((t) => {
      let totalDurationMin = 0;
      let totalGuests = 0;
      let totalRevenue = 0n;
      for (const o of t.orders) {
        totalGuests += o.guestCount;
        if (o.closedAt) {
          totalDurationMin += Math.max(1, (o.closedAt.getTime() - o.openedAt.getTime()) / 60_000);
        }
        for (const s of o.sales) {
          totalRevenue += s.grandTotalMinor;
        }
      }
      const turns = t.orders.length;
      return {
        tableId: t.id,
        tableCode: t.code,
        tableName: t.name,
        areaName: t.diningArea.name,
        capacity: t.capacity,
        completedTurns: turns,
        avgDurationMinutes: turns > 0 ? Math.round(totalDurationMin / turns) : 0,
        avgGuestsPerTurn: turns > 0 ? Number((totalGuests / turns).toFixed(1)) : 0,
        revenueMinor: totalRevenue,
      };
    });

    return serializeSafeJson({
      period: { fromUtc: from.toISOString(), toUtc: to.toISOString() },
      tables: rows,
    });
  }

  async getKitchenPrepTimeReport(
    db: TenantPrismaClient,
    branchId: string,
    fromStr?: string,
    toStr?: string,
  ) {
    const to = toStr ? new Date(toStr) : new Date();
    const from = fromStr ? new Date(fromStr) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);

    const tickets = await db.kitchenTicket.findMany({
      where: { branchId, dispatchedAt: { gte: from, lte: to } },
    });

    const byStation = new Map<
      KitchenStation,
      {
        station: KitchenStation;
        totalTickets: number;
        completedTickets: number;
        cancelledTickets: number;
        overdueTickets: number;
        waitSecSum: number;
        waitSamples: number;
        prepSecSum: number;
        prepSamples: number;
        totalSecSum: number;
        totalSamples: number;
      }
    >();

    for (const tk of tickets) {
      const s = byStation.get(tk.station) ?? {
        station: tk.station,
        totalTickets: 0,
        completedTickets: 0,
        cancelledTickets: 0,
        overdueTickets: 0,
        waitSecSum: 0,
        waitSamples: 0,
        prepSecSum: 0,
        prepSamples: 0,
        totalSecSum: 0,
        totalSamples: 0,
      };
      s.totalTickets += 1;
      if (tk.status === 'CANCELLED') s.cancelledTickets += 1;
      if (tk.status === 'READY' || tk.status === 'SERVED') s.completedTickets += 1;

      if (tk.startedAt) {
        s.waitSecSum += Math.max(0, (tk.startedAt.getTime() - tk.dispatchedAt.getTime()) / 1000);
        s.waitSamples += 1;
      }
      if (tk.readyAt && tk.startedAt) {
        s.prepSecSum += Math.max(0, (tk.readyAt.getTime() - tk.startedAt.getTime()) / 1000);
        s.prepSamples += 1;
      }
      const finishTime = tk.servedAt ?? tk.readyAt;
      if (finishTime) {
        const totalSec = Math.max(0, (finishTime.getTime() - tk.dispatchedAt.getTime()) / 1000);
        s.totalSecSum += totalSec;
        s.totalSamples += 1;
        if (totalSec > 900) s.overdueTickets += 1;
      }
      byStation.set(tk.station, s);
    }

    const stations = Array.from(byStation.values()).map((st) => ({
      station: st.station,
      totalTickets: st.totalTickets,
      completedTickets: st.completedTickets,
      cancelledTickets: st.cancelledTickets,
      overdueTickets: st.overdueTickets,
      avgWaitToStartSeconds: st.waitSamples > 0 ? Math.round(st.waitSecSum / st.waitSamples) : 0,
      avgPrepSeconds: st.prepSamples > 0 ? Math.round(st.prepSecSum / st.prepSamples) : 0,
      avgTotalSeconds: st.totalSamples > 0 ? Math.round(st.totalSecSum / st.totalSamples) : 0,
    }));

    return {
      period: { fromUtc: from.toISOString(), toUtc: to.toISOString() },
      stations,
    };
  }
}
