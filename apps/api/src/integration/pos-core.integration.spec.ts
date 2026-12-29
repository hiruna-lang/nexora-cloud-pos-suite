import { TenantPrismaClient } from '@nexora/db-tenant';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_CODES } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { CryptoService } from '../common/crypto/crypto.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { InventoryService } from '../modules/inventory/inventory.service';
import { PurchasingService } from '../modules/purchasing/purchasing.service';
import { SalesService } from '../modules/sales/sales.service';
import { ReturnsService } from '../modules/returns/returns.service';
import { ShiftsService } from '../modules/shifts/shifts.service';
import { UsersService } from '../modules/users/users.service';
import { RestaurantKdsGateway } from '../modules/industries/restaurant/restaurant-kds.gateway';
import { RestaurantService } from '../modules/industries/restaurant/restaurant.service';

/**
 * Real PostgreSQL ACID, Concurrency & Restaurant Acceptance Test Suite.
 * Runs against a live PostgreSQL database when TEST_TENANT_DATABASE_URL is set.
 * Never simulates PostgreSQL row locking with mocks.
 */
const dbUrl = process.env['TEST_TENANT_DATABASE_URL'];
const describeLive = dbUrl ? describe : describe.skip;

describeLive('Live PostgreSQL Concurrency & End-to-End POS Suite', () => {
  const db = dbUrl
    ? new TenantPrismaClient({ datasources: { db: { url: dbUrl } } })
    : (null as unknown as TenantPrismaClient);

  const crypto = new CryptoService();
  const idempotency = new IdempotencyService(crypto);
  const inventoryService = new InventoryService(idempotency);
  const purchasingService = new PurchasingService(idempotency, inventoryService);
  const salesService = new SalesService(idempotency, inventoryService);
  const returnsService = new ReturnsService(idempotency, inventoryService);
  const shiftsService = new ShiftsService(new CryptoService());
  const usersService = new UsersService(crypto);
  const restaurantService = new RestaurantService(
    idempotency,
    inventoryService,
    new RestaurantKdsGateway(),
    crypto,
  );

  afterAll(async () => {
    if (dbUrl && db) {
      await db.$disconnect();
    }
  });

  async function loadFixtureContext() {
    const branch = await db.branch.findFirstOrThrow({
      include: { warehouses: true, terminals: true },
    });
    const userRow = await db.user.findFirstOrThrow({
      where: { isActive: true, roles: { some: { role: { code: 'BRANCH_MANAGER' } } } },
    });
    const tenant: TenantContext = {
      tenantId: 'demo-restaurant-tenant',
      subdomain: 'demo-restaurant',
      businessName: 'Ceylon Spice Kitchen (Demo)',
      environment: 'DEMO',
      productEditionCode: 'restaurant',
      enabledModules: [
        'core.pos',
        'core.catalogue',
        'core.inventory',
        'core.shifts',
        'core.returns',
        'restaurant.tables',
        'restaurant.kot',
        'restaurant.kds',
        'restaurant.recipes',
      ],
      currencyCode: 'LKR',
      timezone: 'Asia/Colombo',
      databaseRef: 'demo_restaurant_sandbox',
      isDemo: true,
    };
    const user: AuthenticatedUser = {
      id: userRow.id,
      email: userRow.email,
      fullName: userRow.fullName,
      roles: [ROLE_CODES.BUSINESS_OWNER],
      permissions: [...DEFAULT_ROLE_PERMISSIONS[ROLE_CODES.BUSINESS_OWNER]],
      branchIds: [branch.id],
      mfaVerified: true,
      sessionId: 'integration-test-session',
      tenantId: tenant.tenantId,
    };

    let shift = await db.registerShift.findFirst({
      where: { terminalId: branch.terminals[0]!.id, status: 'OPEN' },
    });
    if (!shift) {
      const opened = await shiftsService.openShift({
        db,
        actorUserId: user.id,
        input: {
          branchId: branch.id,
          terminalId: branch.terminals[0]!.id,
          openingFloatMinor: 1000000,
        },
      });
      shift = await db.registerShift.findUniqueOrThrow({ where: { id: opened.id } });
    }

    return {
      branch,
      warehouse: branch.warehouses[0]!,
      terminal: branch.terminals[0]!,
      shift,
      tenant,
      user,
    };
  }

  it('prevents two concurrent cashiers from overselling the final available unit (SELECT FOR UPDATE)', async () => {
    const { branch, warehouse, terminal, shift, tenant, user } = await loadFixtureContext();
    const uom = await db.unitOfMeasure.findFirstOrThrow();

    const sku = `RACE-SKU-${Date.now()}`;
    const prod = await db.product.create({
      data: {
        name: 'Concurrency Race Test Item',
        unitOfMeasureId: uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku,
            name: 'Race Test Variant',
            costMinor: 50000n,
            sellingPriceMinor: 100000n,
          },
        },
      },
      include: { variants: true },
    });
    const variant = prod.variants[0]!;
    await db.inventoryBalance.create({
      data: {
        warehouseId: warehouse.id,
        variantId: variant.id,
        quantityOnHand: '1.0000',
        weightedAvgCostMinor: 50000n,
      },
    });

    const basePayload = {
      branchId: branch.id,
      warehouseId: warehouse.id,
      terminalId: terminal.id,
      registerShiftId: shift.id,
      holdOnly: false,
      invoiceDiscount: { type: 'NONE' as const },
      serviceChargeBps: 0,
      cashRoundingUnitMinor: 0,
      lines: [{ variantId: variant.id, quantityDecimal: '1', discount: { type: 'NONE' as const } }],
      payments: [{ method: 'CASH' as const, amountMinor: 100000, tenderedMinor: 100000 }],
    };

    const [r1, r2] = await Promise.allSettled([
      salesService.checkout({
        db,
        tenant,
        user,
        input: { ...basePayload, idempotencyKey: `race-c1-${Date.now()}` },
      }),
      salesService.checkout({
        db,
        tenant,
        user,
        input: { ...basePayload, idempotencyKey: `race-c2-${Date.now()}` },
      }),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const finalBal = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: variant.id } },
    });
    expect(Number(finalBal.quantityOnHand)).toBe(0);

    const winningSale = (
      fulfilled[0] as PromiseFulfilledResult<{
        data: { id: string; lines: Array<{ id: string }> };
      }>
    ).value.data;

    // Linked Return restores restockable stock back to 1
    const ret1 = await returnsService.processReturn({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `ret-1-${Date.now()}`,
        originalSaleId: winningSale.id,
        warehouseId: warehouse.id,
        registerShiftId: shift.id,
        reason: 'Integration test return',
        refundMethod: 'CASH',
        lines: [
          {
            saleLineId: winningSale.lines[0]!.id,
            quantityDecimal: '1',
            disposition: 'RESTOCKABLE',
          },
        ],
      },
    });
    expect(ret1.replayed).toBe(false);

    const afterReturnBal = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: variant.id } },
    });
    expect(Number(afterReturnBal.quantityOnHand)).toBe(1);

    // Double refund attempt must be rejected
    await expect(
      returnsService.processReturn({
        db,
        actorUserId: user.id,
        input: {
          idempotencyKey: `ret-2-${Date.now()}`,
          originalSaleId: winningSale.id,
          warehouseId: warehouse.id,
          reason: 'Illegal double refund attempt',
          refundMethod: 'CASH',
          lines: [
            {
              saleLineId: winningSale.lines[0]!.id,
              quantityDecimal: '1',
              disposition: 'RESTOCKABLE',
            },
          ],
        },
      }),
    ).rejects.toThrow();
  });

  it('runs complete Restaurant POS workflow: Table Order -> Idempotent KOT -> KDS -> Split -> Settle & Free Table', async () => {
    const { branch, warehouse, terminal, shift, tenant, user } = await loadFixtureContext();
    const table = await db.restaurantTable.findFirstOrThrow({
      where: { branchId: branch.id, status: 'AVAILABLE' },
    });
    const kottuVariant = await db.productVariant.findUniqueOrThrow({
      where: { sku: 'MNU-KOTTU-CHKN' },
    });
    const chickenIng = await db.productVariant.findUniqueOrThrow({
      where: { sku: 'ING-CHKN-KG' },
    });
    const beforeChicken = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: chickenIng.id } },
    });

    // 1. Open table order
    const order = await restaurantService.createOrder({
      db,
      tenant,
      user,
      input: {
        branchId: branch.id,
        orderType: 'DINE_IN',
        tableId: table.id,
        guestCount: 3,
        items: [{ variantId: kottuVariant.id, quantityDecimal: '2', courseNo: 1, modifierIds: [] }],
      },
    });
    expect(order.status).toBe('OPEN');

    // 2. Dispatch KOT twice with identical idempotencyKey -> zero duplicate KOT
    const kotKey = `kot-e2e-${Date.now()}`;
    const kot1 = await restaurantService.dispatchKot({
      db,
      tenant,
      orderId: order.id,
      warehouseId: warehouse.id,
      user,
      input: { idempotencyKey: kotKey },
    });
    const kot2 = await restaurantService.dispatchKot({
      db,
      tenant,
      orderId: order.id,
      warehouseId: warehouse.id,
      user,
      input: { idempotencyKey: kotKey },
    });
    expect(kot1.replayed).toBe(false);
    expect(kot2.replayed).toBe(true);
    expect(kot1.data).toHaveLength(1);

    // 3. KDS transitions
    const ticketId = kot1.data[0]!.id;
    const prep = await restaurantService.updateKotStatus({
      db,
      tenant,
      ticketId,
      user,
      input: { status: 'PREPARING' },
    });
    expect(prep.status).toBe('PREPARING');
    const served = await restaurantService.updateKotStatus({
      db,
      tenant,
      ticketId,
      user,
      input: { status: 'SERVED' },
    });
    expect(served.status).toBe('SERVED');

    // 4. Split bill 3 ways -> shares must sum exactly to grandTotalMinor
    const split = await restaurantService.previewBillSplit({
      db,
      orderId: order.id,
      mode: 'BY_EQUAL_PARTS',
      partCount: 3,
    });
    const shares = (split as { shares: Array<{ amountMinor: number }> }).shares;
    const grandTotal = (split as { grandTotalMinor: number }).grandTotalMinor;
    expect(shares.reduce((s, x) => s + x.amountMinor, 0)).toBe(grandTotal);

    // 5. Settle table order -> closes order, frees table, deducts recipe chicken ONCE (2 * 0.25kg = 0.5kg)
    const saleRes = await salesService.checkout({
      db,
      tenant,
      user,
      input: {
        idempotencyKey: `settle-e2e-${Date.now()}`,
        branchId: branch.id,
        warehouseId: warehouse.id,
        terminalId: terminal.id,
        registerShiftId: shift.id,
        restaurantOrderId: order.id,
        holdOnly: false,
        invoiceDiscount: { type: 'NONE' },
        serviceChargeBps: order.serviceChargeBps,
        cashRoundingUnitMinor: 0,
        lines: [{ variantId: kottuVariant.id, quantityDecimal: '2', discount: { type: 'NONE' } }],
        payments: [{ method: 'LANKA_QR', amountMinor: grandTotal, referenceNo: 'QR-TEST-001' }],
      },
    });
    expect(saleRes.data.grandTotalMinor).toBe(grandTotal);

    const closedOrder = await db.restaurantOrder.findUniqueOrThrow({ where: { id: order.id } });
    expect(closedOrder.status).toBe('PAID');

    const freedTable = await db.restaurantTable.findUniqueOrThrow({ where: { id: table.id } });
    expect(freedTable.status).toBe('AVAILABLE');

    const afterChicken = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: chickenIng.id } },
    });
    expect(Number(beforeChicken.quantityOnHand) - Number(afterChicken.quantityOnHand)).toBeCloseTo(
      0.5,
      4,
    );
  });

  it('enforces table reservation conflict prevention, merges two open table bills, and computes restaurant analytics', async () => {
    const { branch, tenant, user } = await loadFixtureContext();
    const tables = await db.restaurantTable.findMany({
      where: { branchId: branch.id, status: 'AVAILABLE' },
      take: 2,
    });
    expect(tables.length).toBeGreaterThanOrEqual(2);
    const [tA, tB] = tables as [(typeof tables)[0], (typeof tables)[0]];

    // 1. Create reservation + verify overlapping booking on the same table is REJECTED (409)
    const from = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const to = new Date(from.getTime() + 90 * 60 * 1000);
    const res1 = await restaurantService.createReservation({
      db,
      actorUserId: user.id,
      input: {
        branchId: branch.id,
        tableId: tA.id,
        guestName: 'Nimal Perera',
        guestPhone: '0771234567',
        partySize: 2,
        reservedFrom: from.toISOString(),
        reservedTo: to.toISOString(),
      },
    });
    expect(res1.status).toBe('CONFIRMED');

    await expect(
      restaurantService.createReservation({
        db,
        actorUserId: user.id,
        input: {
          branchId: branch.id,
          tableId: tA.id,
          guestName: 'Conflicting Guest',
          guestPhone: '0779998888',
          partySize: 2,
          reservedFrom: new Date(from.getTime() + 30 * 60 * 1000).toISOString(),
          reservedTo: new Date(to.getTime() + 30 * 60 * 1000).toISOString(),
        },
      }),
    ).rejects.toThrow();

    // Cancel reservation cleanly so future runs stay conflict-free
    await restaurantService.updateReservationStatus({
      db,
      reservationId: res1.id,
      input: { status: 'CANCELLED' },
      actorUserId: user.id,
    });

    // 2. Open two tables and MERGE tB into tA -> tB must return to AVAILABLE and tA holds both items
    const limeVariant = await db.productVariant.findUniqueOrThrow({
      where: { sku: 'DRK-LIME-SODA' },
    });
    const ordA = await restaurantService.createOrder({
      db,
      tenant,
      user,
      input: {
        branchId: branch.id,
        orderType: 'DINE_IN',
        tableId: tA.id,
        guestCount: 2,
        items: [{ variantId: limeVariant.id, quantityDecimal: '1', courseNo: 1, modifierIds: [] }],
      },
    });
    const ordB = await restaurantService.createOrder({
      db,
      tenant,
      user,
      input: {
        branchId: branch.id,
        orderType: 'DINE_IN',
        tableId: tB.id,
        guestCount: 2,
        items: [{ variantId: limeVariant.id, quantityDecimal: '2', courseNo: 1, modifierIds: [] }],
      },
    });

    const merged = await restaurantService.mergeOrders({
      db,
      tenant,
      actorUserId: user.id,
      input: {
        sourceOrderId: ordB.id,
        targetOrderId: ordA.id,
        sourceExpectedVersion: ordB.version,
        targetExpectedVersion: ordA.version,
      },
    });
    expect(merged.items).toHaveLength(2);
    expect(merged.guestCount).toBe(4);

    const freedB = await db.restaurantTable.findUniqueOrThrow({ where: { id: tB.id } });
    expect(freedB.status).toBe('AVAILABLE');

    // Clean up merged test order & release tA
    await db.restaurantOrder.update({ where: { id: ordA.id }, data: { status: 'CANCELLED', closedAt: new Date() } });
    await db.restaurantTable.update({ where: { id: tA.id }, data: { status: 'AVAILABLE' } });

    // 3. Verify Manager Approval & real PostgreSQL Waiter/Turnover/KDS analytics reports
    const approval = await restaurantService.verifyManagerApproval({
      db,
      branchId: branch.id,
      requestedByUserId: user.id,
      input: {
        managerEmail: user.email,
        passwordOrPin: '1234',
        action: 'KOT_CANCEL',
        reason: 'Guest changed dish selection',
      },
    });
    expect(approval.approved).toBe(true);

    const [waiterRpt, turnoverRpt, kdsRpt] = await Promise.all([
      restaurantService.getWaiterPerformanceReport(db, branch.id),
      restaurantService.getTableTurnoverReport(db, branch.id),
      restaurantService.getKitchenPrepTimeReport(db, branch.id),
    ]);
    expect(waiterRpt.waiters.length).toBeGreaterThanOrEqual(1);
    expect(turnoverRpt.tables.length).toBeGreaterThanOrEqual(6);
    expect(kdsRpt.stations.length).toBeGreaterThanOrEqual(1);
  });

  it('verifies Universal Core Purchasing lifecycle: Supplier -> PO -> Approve -> Partial/Full Idempotent GRN -> Supplier Payment -> Statement', async () => {
    const { warehouse, user } = await loadFixtureContext();
    const uom = await db.unitOfMeasure.findFirstOrThrow();

    const prod = await db.product.create({
      data: {
        name: `PO Flow Item ${Date.now()}`,
        unitOfMeasureId: uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `PO-SKU-${Date.now()}`,
            name: 'PO Flow Variant',
            costMinor: 40000n,
            sellingPriceMinor: 80000n,
          },
        },
      },
      include: { variants: true },
    });
    const variant = prod.variants[0]!;

    const supplier = (await purchasingService.createSupplier({
      db,
      actorUserId: user.id,
      input: { name: `Lanka Spice Co ${Date.now()}`, phone: '0771234567' },
    })) as { id: string };

    const po = (await purchasingService.createPurchaseOrder({
      db,
      actorUserId: user.id,
      input: {
        supplierId: supplier.id,
        lines: [{ variantId: variant.id, orderedQtyDecimal: '10', unitCostMinor: 45000 }],
      },
    })) as { id: string; status: string };
    expect(po.status).toBe('DRAFT');

    const approvedPo = (await purchasingService.approvePurchaseOrder(db, po.id, user.id)) as {
      status: string;
    };
    expect(approvedPo.status).toBe('APPROVED');

    // Partial GRN (4 of 10) + duplicate replay guard
    const grnKey1 = `grn-part-${Date.now()}`;
    const g1 = await purchasingService.receiveGoods({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: grnKey1,
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        purchaseOrderId: po.id,
        lines: [{ variantId: variant.id, quantityDecimal: '4', unitCostMinor: 45000 }],
      },
    });
    const g1Replay = await purchasingService.receiveGoods({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: grnKey1,
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        purchaseOrderId: po.id,
        lines: [{ variantId: variant.id, quantityDecimal: '4', unitCostMinor: 45000 }],
      },
    });
    expect(g1.replayed).toBe(false);
    expect(g1Replay.replayed).toBe(true);

    const poPartial = await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    expect(poPartial.status).toBe('PARTIALLY_RECEIVED');

    // Remaining GRN (6 of 10) -> PO becomes RECEIVED
    await purchasingService.receiveGoods({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `grn-final-${Date.now()}`,
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        purchaseOrderId: po.id,
        lines: [{ variantId: variant.id, quantityDecimal: '6', unitCostMinor: 50000 }],
      },
    });
    const poDone = await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    expect(poDone.status).toBe('RECEIVED');

    // Pay supplier LKR 2000.00 (200000 minor) out of 4*45000 + 6*50000 = 480000 minor
    await purchasingService.recordSupplierPayment({
      db,
      supplierId: supplier.id,
      actorUserId: user.id,
      input: {
        idempotencyKey: `spay-${Date.now()}`,
        amountMinor: 200000,
        method: 'BANK_TRANSFER',
        referenceNo: 'BOC-TX-101',
      },
    });

    const stmt = (await purchasingService.getSupplierStatement(db, supplier.id)) as unknown as {
      totalInvoicedMinor: number;
      totalPaidMinor: number;
      currentBalanceMinor: number;
      entries: Array<{ runningBalanceMinor: number }>;
    };
    expect(stmt.totalInvoicedMinor).toBe(480000);
    expect(stmt.totalPaidMinor).toBe(200000);
    expect(stmt.currentBalanceMinor).toBe(280000);
    expect(stmt.entries.at(-1)?.runningBalanceMinor).toBe(280000);
  });

  it('verifies Stock Transfer dispatch/receive, Physical Stock Count manager approval, Customer Credit Limit, and Edition-Scoped User + TOTP MFA + Session Revocation', async () => {
    const { branch, warehouse, terminal, shift, tenant, user } = await loadFixtureContext();
    const uom = await db.unitOfMeasure.findFirstOrThrow();

    // 1. Secondary warehouse for stock transfer test
    const destWh = await db.warehouse.create({
      data: {
        branchId: branch.id,
        code: `WH-SUB-${Date.now().toString().slice(-4)}`,
        name: 'Secondary Kitchen Store',
      },
    });
    const prod = await db.product.create({
      data: {
        name: `Transfer Item ${Date.now()}`,
        unitOfMeasureId: uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `TRF-SKU-${Date.now()}`,
            name: 'Transfer Test Variant',
            costMinor: 10000n,
            sellingPriceMinor: 250000n,
          },
        },
      },
      include: { variants: true },
    });
    const variant = prod.variants[0]!;
    await db.inventoryBalance.create({
      data: {
        warehouseId: warehouse.id,
        variantId: variant.id,
        quantityOnHand: '10.0000',
        weightedAvgCostMinor: 10000n,
      },
    });

    const trfRes = (await inventoryService.dispatchTransfer({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `trf-${Date.now()}`,
        fromWarehouseId: warehouse.id,
        toWarehouseId: destWh.id,
        lines: [{ variantId: variant.id, quantityDecimal: '4' }],
      },
    })) as { data: { id: string; status: string } };
    expect(trfRes.data.status).toBe('DISPATCHED');

    await inventoryService.receiveTransfer(db, trfRes.data.id, user.id);
    const [srcBal, dstBal] = await Promise.all([
      db.inventoryBalance.findUniqueOrThrow({
        where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: variant.id } },
      }),
      db.inventoryBalance.findUniqueOrThrow({
        where: { warehouseId_variantId: { warehouseId: destWh.id, variantId: variant.id } },
      }),
    ]);
    expect(Number(srcBal.quantityOnHand)).toBe(6);
    expect(Number(dstBal.quantityOnHand)).toBe(4);

    // 2. Cycle Stock Count -> Manager Approval adjusts balance from 4 to 3
    const count = (await inventoryService.createStockCount({
      db,
      actorUserId: user.id,
      input: {
        warehouseId: destWh.id,
        countType: 'CYCLE',
        lines: [{ variantId: variant.id, countedQtyDecimal: '3' }],
      },
    })) as { id: string; status: string };
    expect(count.status).toBe('PENDING_APPROVAL');
    await inventoryService.approveStockCount(db, count.id, user.id);
    const dstAfterCount = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: destWh.id, variantId: variant.id } },
    });
    expect(Number(dstAfterCount.quantityOnHand)).toBe(3);

    // 3. Customer Credit Limit Enforcement (Limit LKR 5,000 = 500,000 minor)
    const cust = await db.customer.create({
      data: {
        code: `CUST-T-${Date.now().toString().slice(-5)}`,
        name: 'Credit Limit Test Corp',
        phone: '0775551234',
        creditLimitMinor: 500000n,
      },
    });
    // Selling 3 * 250,000 = 750,000 minor on CREDIT must be rejected
    await expect(
      salesService.checkout({
        db,
        tenant,
        user,
        input: {
          idempotencyKey: `cred-over-${Date.now()}`,
          branchId: branch.id,
          warehouseId: warehouse.id,
          terminalId: terminal.id,
          registerShiftId: shift.id,
          customerId: cust.id,
          holdOnly: false,
          invoiceDiscount: { type: 'NONE' },
          serviceChargeBps: 0,
          cashRoundingUnitMinor: 0,
          lines: [{ variantId: variant.id, quantityDecimal: '3', discount: { type: 'NONE' } }],
          payments: [{ method: 'CREDIT', amountMinor: 750000 }],
        },
      }),
    ).rejects.toThrow();

    // Selling 1 * 250,000 on CREDIT succeeds and increments balanceMinor to 250,000
    await salesService.checkout({
      db,
      tenant,
      user,
      input: {
        idempotencyKey: `cred-ok-${Date.now()}`,
        branchId: branch.id,
        warehouseId: warehouse.id,
        terminalId: terminal.id,
        registerShiftId: shift.id,
        customerId: cust.id,
        holdOnly: false,
        invoiceDiscount: { type: 'NONE' },
        serviceChargeBps: 0,
        cashRoundingUnitMinor: 0,
        lines: [{ variantId: variant.id, quantityDecimal: '1', discount: { type: 'NONE' } }],
        payments: [{ method: 'CREDIT', amountMinor: 250000 }],
      },
    });
    const custAfter = await db.customer.findUniqueOrThrow({ where: { id: cust.id } });
    expect(Number(custAfter.balanceMinor)).toBe(250000);

    // 4. Edition Role Guard + User Creation + TOTP MFA + Deactivation revokes sessions
    await expect(
      usersService.createUser({
        db,
        tenant,
        actorUserId: user.id,
        input: {
          email: `illegal-role-${Date.now()}@demo.nexorapos.lk`,
          fullName: 'Illegal Role User',
          password: 'ValidPassword#1',
          roleCodes: ['PHARMACIST'],
          branchIds: [branch.id],
        },
      }),
    ).rejects.toThrow();

    const staff = (await usersService.createUser({
      db,
      tenant,
      actorUserId: user.id,
      input: {
        email: `staff-${Date.now()}@demo.nexorapos.lk`,
        fullName: 'Test Cashier Staff',
        password: 'ValidPassword#1',
        roleCodes: ['CASHIER'],
        branchIds: [branch.id],
      },
    })) as { id: string };

    const activeSess = await db.session.create({
      data: {
        userId: staff.id,
        tenantId: tenant.tenantId,
        tokenHash: crypto.sha256Hex(`sess-test-${Date.now()}`),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const enroll = await usersService.enrollMfa(db, staff.id, tenant.businessName);
    const liveTotp = crypto.computeTotp(enroll.secret);
    const confirmed = await usersService.confirmMfa(db, staff.id, activeSess.id, liveTotp);
    expect(confirmed.mfaEnabled).toBe(true);

    // Deactivating user must immediately revoke active sessions
    await usersService.setUserActiveStatus({
      db,
      targetUserId: staff.id,
      isActive: false,
      actorUserId: user.id,
    });
    const revokedSess = await db.session.findUniqueOrThrow({ where: { id: activeSess.id } });
    expect(revokedSess.revokedAt).not.toBeNull();
  });
});
