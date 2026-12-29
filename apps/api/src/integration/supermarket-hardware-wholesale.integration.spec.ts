import { TenantPrismaClient } from '@nexora/db-tenant';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_CODES } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { CryptoService } from '../common/crypto/crypto.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { InventoryService } from '../modules/inventory/inventory.service';
import { ReturnsService } from '../modules/returns/returns.service';
import { SalesService } from '../modules/sales/sales.service';
import { ShiftsService } from '../modules/shifts/shifts.service';
import { SupermarketService } from '../modules/industries/supermarket/supermarket.service';
import { TradeService } from '../modules/industries/trade/trade.service';

/**
 * Live Docker PostgreSQL 16 Acceptance Suite:
 * - Product 04 (Supermarket POS): PLU, weight/price scale barcodes, FEFO batch selection + expiry/quarantine block,
 *   pack-to-unit conversion, shrinkage, reorder suggestions, manager void, and department/hourly/cashier analytics.
 * - Product 05 (Hardware POS) & Product 07 (Wholesale POS): Fractional base-unit conversions, price tiers,
 *   contractor projects, Quotation -> Approve -> Sales Order -> Partial Delivery -> Backorder -> Invoice
 *   WITHOUT duplicate inventory deduction, plus Advances, Cheques, Warranties & Profitability.
 */
const dbUrl = process.env['TEST_TENANT_DATABASE_URL'];
const describeLive = dbUrl ? describe : describe.skip;

describeLive('Products 04 (Supermarket), 05 (Hardware) & 07 (Wholesale) Live PostgreSQL Suite', () => {
  const db = dbUrl
    ? new TenantPrismaClient({ datasources: { db: { url: dbUrl } } })
    : (null as unknown as TenantPrismaClient);

  const crypto = new CryptoService();
  const idempotency = new IdempotencyService(crypto);
  const inventoryService = new InventoryService(idempotency);
  const salesService = new SalesService(idempotency, inventoryService);
  const shiftsService = new ShiftsService(new CryptoService());
  const supermarketService = new SupermarketService(idempotency, inventoryService, crypto);
  const tradeService = new TradeService(idempotency, inventoryService);

  afterAll(async () => {
    if (dbUrl && db) await db.$disconnect();
  });

  async function loadContext() {
    const branch = await db.branch.findFirstOrThrow({
      include: { warehouses: true, terminals: true },
    });
    const userRow = await db.user.findFirstOrThrow({
      where: { isActive: true, roles: { some: { role: { code: 'BRANCH_MANAGER' } } } },
    });
    const uom = await db.unitOfMeasure.findFirstOrThrow();

    const tenant: TenantContext = {
      tenantId: 'demo-shw-tenant',
      subdomain: 'demo-supermarket',
      businessName: 'FreshWay & Serendib Trade (Demo)',
      environment: 'DEMO',
      productEditionCode: 'supermarket',
      enabledModules: [
        'core.pos',
        'core.catalogue',
        'core.inventory',
        'core.customers',
        'core.shifts',
        'retail.promotions',
        'supermarket.weighted_barcodes',
        'supermarket.fefo',
        'hardware.quotations',
        'wholesale.orders',
      ],
      currencyCode: 'LKR',
      timezone: 'Asia/Colombo',
      databaseRef: 'demo_shw',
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
      sessionId: 'shw-test-session',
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
          openingFloatMinor: 500000,
        },
      });
      shift = await db.registerShift.findUniqueOrThrow({ where: { id: opened.id } });
    }

    return {
      branch,
      warehouse: branch.warehouses[0]!,
      terminal: branch.terminals[0]!,
      shift,
      uom,
      tenant,
      user,
    };
  }

  it('Supermarket POS: Weight/Price Scale Barcodes + PLU + FEFO Batch Deduction (skipping Expired & Quarantined) + Pack Break + Shrinkage + Reorder + Manager Void + Analytics', async () => {
    const { branch, warehouse, terminal, shift, uom, tenant, user } = await loadContext();
    const ts = Date.now();
    const plu = String(ts).slice(-5);

    const produce = await db.product.create({
      data: {
        name: `Red Onions Weighted ${ts}`,
        unitOfMeasureId: uom.id,
        itemType: 'STOCK',
        pluCode: plu,
        isWeighted: true,
        department: 'Fresh Produce',
        trackBatches: true,
        trackExpiry: true,
        variants: {
          create: {
            sku: `SM-ONION-${ts}`,
            name: 'Red Onions (1 kg)',
            costMinor: 32000n,
            sellingPriceMinor: 48000n,
            reorderLevel: '20.0000',
          },
        },
      },
      include: { variants: true },
    });
    const variant = produce.variants[0]!;
    await db.inventoryBalance.create({
      data: {
        warehouseId: warehouse.id,
        variantId: variant.id,
        quantityOnHand: '15.0000',
        weightedAvgCostMinor: 32000n,
      },
    });

    // 1. Scan weight-embedded EAN-13 barcode: prefix 20 + 5-digit PLU + 01250 (1.250 kg) + check digit 0
    const weightBarcode = `20${plu}012500`;
    const scannedWeight = (await supermarketService.scanLaneCode(
      db,
      warehouse.id,
      weightBarcode,
    )) as unknown as { scanMode: string; quantityDecimal: string; variant: { id: string } };
    expect(scannedWeight.scanMode).toBe('WEIGHT');
    expect(scannedWeight.quantityDecimal).toBe('1.250');
    expect(scannedWeight.variant.id).toBe(variant.id);

    // 2. FEFO Batches: EXPIRED (5), QUARANTINED (5), EARLY valid (2), LATE valid (10)
    const now = Date.now();
    await db.inventoryBatch.createMany({
      data: [
        {
          warehouseId: warehouse.id,
          variantId: variant.id,
          batchNumber: `B-EXPIRED-${ts}`,
          expiryDate: new Date(now - 2 * 86_400_000),
          quantityOnHand: '5.0000',
          unitCostMinor: 32000n,
        },
        {
          warehouseId: warehouse.id,
          variantId: variant.id,
          batchNumber: `B-QUAR-${ts}`,
          expiryDate: new Date(now + 2 * 86_400_000),
          quantityOnHand: '5.0000',
          isQuarantined: true,
          unitCostMinor: 32000n,
        },
        {
          warehouseId: warehouse.id,
          variantId: variant.id,
          batchNumber: `B-EARLY-${ts}`,
          expiryDate: new Date(now + 5 * 86_400_000),
          quantityOnHand: '2.0000',
          unitCostMinor: 32000n,
        },
        {
          warehouseId: warehouse.id,
          variantId: variant.id,
          batchNumber: `B-LATE-${ts}`,
          expiryDate: new Date(now + 60 * 86_400_000),
          quantityOnHand: '10.0000',
          unitCostMinor: 32000n,
        },
      ],
    });

    // Deduct 3 kg via FEFO -> skips expired & quarantined, exhausts B-EARLY (2) and takes 1 from B-LATE
    const fefo = (await supermarketService.deductFefoBatchStock({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `fefo-${ts}`,
        warehouseId: warehouse.id,
        variantId: variant.id,
        quantityDecimal: '3',
      },
    })) as unknown as { data: { allocations: Array<{ batchNumber: string; deductedDecimal: string }> } };
    expect(fefo.data.allocations).toHaveLength(2);
    expect(fefo.data.allocations[0]!.batchNumber).toBe(`B-EARLY-${ts}`);
    expect(Number(fefo.data.allocations[0]!.deductedDecimal)).toBe(2);
    expect(fefo.data.allocations[1]!.batchNumber).toBe(`B-LATE-${ts}`);
    expect(Number(fefo.data.allocations[1]!.deductedDecimal)).toBe(1);

    // Attempting to deduct 20 kg when only 9 kg non-expired/non-quarantined remain must throw
    await expect(
      supermarketService.deductFefoBatchStock({
        db,
        actorUserId: user.id,
        input: {
          idempotencyKey: `fefo-block-${ts}`,
          warehouseId: warehouse.id,
          variantId: variant.id,
          quantityDecimal: '20',
        },
      }),
    ).rejects.toThrow();

    // 3. Pack-to-Unit Conversion: break 2 packs of 12 bottles -> +24 individual bottles
    const packProd = await db.product.create({
      data: {
        name: `Water Pack 12s ${ts}`,
        unitOfMeasureId: uom.id,
        variants: {
          create: [
            { sku: `PK-12-${ts}`, name: 'Water Pack (12)', costMinor: 120000n, sellingPriceMinor: 150000n },
            { sku: `EA-1-${ts}`, name: 'Water Bottle (1)', costMinor: 10000n, sellingPriceMinor: 15000n },
          ],
        },
      },
      include: { variants: true },
    });
    const packVar = packProd.variants.find((v) => v.sku.startsWith('PK-'))!;
    const unitVar = packProd.variants.find((v) => v.sku.startsWith('EA-'))!;
    await db.inventoryBalance.create({
      data: { warehouseId: warehouse.id, variantId: packVar.id, quantityOnHand: '5.0000', weightedAvgCostMinor: 120000n },
    });

    const conv = (await supermarketService.convertPackToUnits({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `pack-${ts}`,
        warehouseId: warehouse.id,
        packVariantId: packVar.id,
        unitVariantId: unitVar.id,
        packsToOpenDecimal: '2',
        unitsPerPack: 12,
      },
    })) as unknown as { data: { packBalanceAfter: string; unitBalanceAfter: string } };
    expect(Number(conv.data.packBalanceAfter)).toBe(3);
    expect(Number(conv.data.unitBalanceAfter)).toBe(24);

    // 4. Shrinkage disposal & Reorder suggestion (onHand <= 20 reorderLevel)
    await supermarketService.recordShrinkage({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `shr-${ts}`,
        warehouseId: warehouse.id,
        variantId: variant.id,
        category: 'SPOILAGE',
        quantityDecimal: '1',
        reason: 'Bruised produce removed from shelf',
      },
    });
    const reorders = (await supermarketService.getReorderSuggestions(db, warehouse.id)) as unknown as Array<{
      variantId: string;
    }>;
    expect(reorders.some((r) => r.variantId === variant.id)).toBe(true);

    // 5. Manager-Controlled Void of a suspended HELD bill
    const held = (await salesService.checkout({
      db,
      tenant,
      user,
      input: {
        idempotencyKey: `held-sm-${ts}`,
        branchId: branch.id,
        warehouseId: warehouse.id,
        terminalId: terminal.id,
        registerShiftId: shift.id,
        holdOnly: true,
        invoiceDiscount: { type: 'NONE' },
        serviceChargeBps: 0,
        cashRoundingUnitMinor: 0,
        lines: [{ variantId: unitVar.id, quantityDecimal: '2', discount: { type: 'NONE' } }],
        payments: [],
      },
    })) as unknown as { data: { id: string } };

    const voided = (await supermarketService.voidHeldSaleWithManagerApproval({
      db,
      saleId: held.data.id,
      managerEmail: user.email,
      passwordOrPin: '1234',
      reason: 'Shopper abandoned basket',
      actorUserId: user.id,
    })) as unknown as { status: string };
    expect(voided.status).toBe('VOIDED');

    // 6. Department Profitability, Hourly Sales & Cashier Performance reports
    const rpt = (await supermarketService.getOperationalReports(db, branch.id)) as unknown as {
      departments: unknown[];
      hourlySales: unknown[];
      cashierPerformance: unknown[];
    };
    expect(Array.isArray(rpt.departments)).toBe(true);
    expect(Array.isArray(rpt.hourlySales)).toBe(true);
    expect(Array.isArray(rpt.cashierPerformance)).toBe(true);
  });

  it('Hardware & Wholesale POS: Project Account + Wholesale Price Tier + Quotation -> Approve -> Sales Order (Base-Unit Conversion) -> Partial Dispatch (Single Deduction) -> Backorders -> Delivery-to-Invoice (Zero Double Deduction) + Advance + Cheque + Warranty', async () => {
    const { branch, warehouse, terminal, shift, uom, tenant, user } = await loadContext();
    const ts = Date.now();

    // Base inventory unit is PIECE; sold in BOX of 12 pieces (conversionFactor = 12)
    const mat = await db.product.create({
      data: {
        name: `PVC Conduit Pipe Box ${ts}`,
        unitOfMeasureId: uom.id,
        variants: {
          create: {
            sku: `HW-PVC-${ts}`,
            name: 'PVC Conduit (Box of 12)',
            costMinor: 10000n, // per base piece
            sellingPriceMinor: 240000n, // per box retail
            wholesalePriceMinor: 210000n,
          },
        },
      },
      include: { variants: true },
    });
    const variant = mat.variants[0]!;
    await db.inventoryBalance.create({
      data: {
        warehouseId: warehouse.id,
        variantId: variant.id,
        quantityOnHand: '100.0000', // 100 base pieces in yard
        weightedAvgCostMinor: 10000n,
      },
    });

    // Wholesale Quantity Price Tier: >= 2 boxes -> LKR 2,000/box (200000 minor)
    await tradeService.upsertPriceTier({
      db,
      actorUserId: user.id,
      input: {
        variantId: variant.id,
        tierName: 'Bulk Contractor Tier (2+ Boxes)',
        minQtyDecimal: '2',
        unitPriceMinor: 200000,
        isTradeOnly: true,
      },
    });

    const contractor = await db.customer.create({
      data: {
        code: `CON-${ts.toString().slice(-5)}`,
        name: 'Lanka Builders Ltd',
        phone: '0778889900',
        creditLimitMinor: 10000000n,
      },
    });
    const project = (await tradeService.createProjectAccount({
      db,
      actorUserId: user.id,
      input: {
        customerId: contractor.id,
        projectName: 'Kandy Commercial Tower Site',
        siteAddress: 'Peradeniya Rd, Kandy',
        creditLimitMinor: 5000000,
      },
    })) as unknown as { id: string };

    // Record LKR 1,000 Customer Advance (100000 minor)
    const advance = (await tradeService.recordAdvance({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `adv-${ts}`,
        customerId: contractor.id,
        projectAccountId: project.id,
        amountMinor: 100000,
        method: 'BANK_TRANSFER',
        referenceNo: 'COMBANK-ADV-1',
      },
    })) as unknown as { data: { id: string } };

    // 1. Quotation for 2.5 boxes (factor 12 -> 30 base pcs) @ tiered LKR 2000/box = LKR 5,000 (500000 minor)
    const qt = (await tradeService.createQuotation({
      db,
      actorUserId: user.id,
      input: {
        branchId: branch.id,
        customerId: contractor.id,
        projectAccountId: project.id,
        validDays: 14,
        lines: [
          {
            variantId: variant.id,
            quantityDecimal: '2.5',
            unitCode: 'BOX',
            conversionFactorDecimal: '12',
          },
        ],
      },
    })) as unknown as { id: string; grandTotalMinor: number };
    expect(qt.grandTotalMinor).toBe(500000);

    await tradeService.approveQuotation(db, qt.id, user.id);

    // 2. Convert Quotation -> Sales Order (reserves 30 base pieces!)
    const convert = () =>
      tradeService.convertQuotationToSalesOrder({
        db,
        quotationId: qt.id,
        warehouseId: warehouse.id,
        customerPoRef: 'LANKA-PO-998',
        salesRepId: user.id,
        reserveStock: true,
        actorUserId: user.id,
      });
    // Two simultaneous conversions must still produce one order and one reservation
    const conversions = await Promise.allSettled([convert(), convert()]);
    const converted = conversions.filter((c) => c.status === 'fulfilled');
    expect(converted).toHaveLength(1);
    const so = converted[0]!.value as unknown as { id: string; lines: Array<{ id: string }> };

    const balAfterReserve = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: variant.id } },
    });
    expect(Number(balAfterReserve.quantityReserved)).toBe(30);

    // 3. Partial Delivery Dispatch of 1.5 boxes (18 base pieces deducted ONCE; 1.0 box remains on backorder!)
    const dn = (await tradeService.dispatchDeliveryNote({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `dn1-${ts}`,
        salesOrderId: so.id,
        vehicleRef: 'WP-LK-4521',
        driverName: 'Sunil',
        lines: [{ salesOrderLineId: so.lines[0]!.id, quantityDecimal: '1.5' }],
      },
    })) as unknown as { data: { id: string } };

    const balAfterDispatch = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: variant.id } },
    });
    expect(Number(balAfterDispatch.quantityOnHand)).toBe(82); // 100 - 18 = 82 base pcs
    expect(Number(balAfterDispatch.quantityReserved)).toBe(12); // 30 - 18 = 12 base pcs still reserved

    // Backorders list must show exact 1.0 BOX pending
    const backorders = (await tradeService.listBackorders(db, [branch.id])) as unknown as Array<{
      salesOrderLineId: string;
      backorderQty: number;
    }>;
    const boLine = backorders.find((b) => b.salesOrderLineId === so.lines[0]!.id);
    expect(boLine?.backorderQty).toBe(1);

    // 4. Invoice Delivery Note #1 (1.5 boxes * 200000 = 300000 minor; applies 100000 advance + 200000 credit)
    // CRITICAL CHECK: Inventory must STILL be 82 (NEVER deducted a second time!)
    const invRes = (await tradeService.invoiceDeliveryNote({
      db,
      tenant,
      user,
      input: {
        idempotencyKey: `inv-dn1-${ts}`,
        deliveryNoteId: dn.data.id,
        terminalId: terminal.id,
        registerShiftId: shift.id,
        applyAdvanceId: advance.data.id,
        payments: [],
        commissionRateBps: 300,
      },
    })) as unknown as {
      data: { sale: { id: string; grandTotalMinor: number }; advanceAppliedMinor: number; duplicateStockPrevented: boolean };
    };
    expect(invRes.data.duplicateStockPrevented).toBe(true);
    expect(invRes.data.sale.grandTotalMinor).toBe(300000);
    expect(invRes.data.advanceAppliedMinor).toBe(100000);

    const balAfterInvoice = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: variant.id } },
    });
    expect(Number(balAfterInvoice.quantityOnHand)).toBe(82); // ZERO double stock deduction!

    // Double invoicing same Delivery Note must be REJECTED
    await expect(
      tradeService.invoiceDeliveryNote({
        db,
        tenant,
        user,
        input: {
          idempotencyKey: `inv-dn1-dup-${ts}`,
          deliveryNoteId: dn.data.id,
          terminalId: terminal.id,
          registerShiftId: shift.id,
          payments: [],
        },
      }),
    ).rejects.toThrow();

    // 4b. Cash for the last box reaches the drawer, and a returned box restocks its 12 pieces
    const dn2 = (await tradeService.dispatchDeliveryNote({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `dn2-${ts}`,
        salesOrderId: so.id,
        lines: [{ salesOrderLineId: so.lines[0]!.id, quantityDecimal: '1' }],
      },
    })) as unknown as { data: { id: string } };
    const invoiceCash = (key: string, amountMinor: number) =>
      tradeService.invoiceDeliveryNote({
        db,
        tenant,
        user,
        input: {
          idempotencyKey: `${key}-${ts}`,
          deliveryNoteId: dn2.data.id,
          terminalId: terminal.id,
          registerShiftId: shift.id,
          payments: [{ method: 'CASH', amountMinor }],
        },
      });
    await expect(invoiceCash('dn2-over', 200001)).rejects.toThrow();
    const drawerBefore = await db.registerShift.findUniqueOrThrow({ where: { id: shift.id } });
    const cashInvoice = (await invoiceCash('dn2-cash', 200000)) as unknown as {
      data: { sale: { id: string; lines: Array<{ id: string; unitCostMinor: number }> } };
    };
    const drawerAfter = await db.registerShift.findUniqueOrThrow({ where: { id: shift.id } });
    expect(drawerAfter.expectedCashMinor - drawerBefore.expectedCashMinor).toBe(200000n);
    const costBalance = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: variant.id } },
    });
    expect(Number(costBalance.quantityOnHand)).toBe(70);
    expect(cashInvoice.data.sale.lines[0]!.unitCostMinor).toBe(
      Number(costBalance.weightedAvgCostMinor || variant.costMinor) * 12,
    );
    await new ReturnsService(idempotency, inventoryService).processReturn({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `dn2-return-${ts}`,
        originalSaleId: cashInvoice.data.sale.id,
        warehouseId: warehouse.id,
        reason: 'Unopened box returned',
        refundMethod: 'BANK_TRANSFER',
        lines: [
          {
            saleLineId: cashInvoice.data.sale.lines[0]!.id,
            quantityDecimal: '1',
            disposition: 'RESTOCKABLE',
          },
        ],
      },
    });
    const balAfterReturn = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: variant.id } },
    });
    expect(Number(balAfterReturn.quantityOnHand)).toBe(82);

    // 5. Post-dated Cheque clears -> reduces contractor AR balance from 200000 to 0
    const chq = (await tradeService.recordCheque({
      db,
      actorUserId: user.id,
      input: {
        customerId: contractor.id,
        saleId: invRes.data.sale.id,
        bankName: 'Commercial Bank PLC',
        chequeNumber: `CHQ-${ts.toString().slice(-6)}`,
        amountMinor: 200000,
        chequeDate: new Date().toISOString(),
      },
    })) as unknown as { id: string };
    const clear = () => tradeService.updateChequeStatus(db, chq.id, 'CLEARED', user.id);
    const clearances = await Promise.allSettled([clear(), clear()]);
    expect(clearances.filter((c) => c.status === 'fulfilled')).toHaveLength(1);
    const contractorFinal = await db.customer.findUniqueOrThrow({ where: { id: contractor.id } });
    expect(Number(contractorFinal.balanceMinor)).toBe(0);
    await tradeService.updateChequeStatus(db, chq.id, 'BOUNCED', user.id);
    const afterBounce = await db.customer.findUniqueOrThrow({ where: { id: contractor.id } });
    expect(Number(afterBounce.balanceMinor)).toBe(200000);

    // 6. Hardware Warranty + Project/Customer Profitability report
    const wrn = (await tradeService.createWarranty({
      db,
      actorUserId: user.id,
      input: {
        saleId: invRes.data.sale.id,
        variantId: variant.id,
        customerId: contractor.id,
        serialOrRef: 'BATCH-HW-2026',
        durationMonths: 24,
      },
    })) as unknown as { status: string };
    expect(wrn.status).toBe('ACTIVE');

    const profit = (await tradeService.getTradeProfitabilityReport(db, branch.id)) as unknown as {
      projects: Array<{ id: string }>;
      customerProfitability: Array<{ customerId: string }>;
    };
    expect(profit.projects.some((p) => p.id === project.id)).toBe(true);
    expect(profit.customerProfitability.some((c) => c.customerId === contractor.id)).toBe(true);
  });
});
