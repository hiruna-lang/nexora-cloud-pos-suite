import { TenantPrismaClient } from '@nexora/db-tenant';
import { deflateRawSync } from 'node:zlib';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_CODES } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { CryptoService } from '../common/crypto/crypto.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { InventoryService } from '../modules/inventory/inventory.service';
import { ReturnsService } from '../modules/returns/returns.service';
import { SalesService } from '../modules/sales/sales.service';
import { ShiftsService } from '../modules/shifts/shifts.service';
import { RetailService } from '../modules/industries/retail/retail.service';
import { FashionService } from '../modules/industries/fashion/fashion.service';

/** Builds a valid minimal OOXML `.xlsx` ZIP buffer in memory for real Excel import testing. */
function buildMinimalXlsxBase64(rows: string[][]): string {
  const sheetRowsXml = rows
    .map(
      (r, rIdx) =>
        `<row r="${rIdx + 1}">${r
          .map((cell, cIdx) => {
            const col = String.fromCharCode(65 + cIdx);
            return `<c r="${col}${rIdx + 1}" t="inlineStr"><is><t>${cell}</t></is></c>`;
          })
          .join('')}</row>`,
    )
    .join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${sheetRowsXml}</sheetData></worksheet>`;
  const nameBuf = Buffer.from('xl/worksheets/sheet1.xml', 'utf8');
  const rawBuf = Buffer.from(xml, 'utf8');
  const compBuf = deflateRawSync(rawBuf);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(8, 8);
  localHeader.writeUInt32LE(compBuf.length, 18);
  localHeader.writeUInt32LE(rawBuf.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(localHeader, 30);

  const cdOffset = localHeader.length + compBuf.length;
  const cdHeader = Buffer.alloc(46 + nameBuf.length);
  cdHeader.writeUInt32LE(0x02014b50, 0);
  cdHeader.writeUInt16LE(20, 4);
  cdHeader.writeUInt16LE(20, 6);
  cdHeader.writeUInt16LE(8, 10);
  cdHeader.writeUInt32LE(compBuf.length, 20);
  cdHeader.writeUInt32LE(rawBuf.length, 24);
  cdHeader.writeUInt16LE(nameBuf.length, 28);
  cdHeader.writeUInt32LE(0, 42);
  nameBuf.copy(cdHeader, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdHeader.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([localHeader, compBuf, cdHeader, eocd]).toString('base64');
}

/**
 * Live Docker PostgreSQL 16 Acceptance Suite — Product 02 (Retail POS) & Product 03 (Fashion POS).
 * Runs against live PostgreSQL when TEST_TENANT_DATABASE_URL is configured.
 */
const dbUrl = process.env['TEST_TENANT_DATABASE_URL'];
const describeLive = dbUrl ? describe : describe.skip;

describeLive('Product 02 (Retail POS) & Product 03 (Clothing & Fashion POS) Live PostgreSQL Suite', () => {
  const db = dbUrl
    ? new TenantPrismaClient({ datasources: { db: { url: dbUrl } } })
    : (null as unknown as TenantPrismaClient);

  const crypto = new CryptoService();
  const idempotency = new IdempotencyService(crypto);
  const inventoryService = new InventoryService(idempotency);
  const returnsService = new ReturnsService(idempotency, inventoryService);
  const salesService = new SalesService(idempotency, inventoryService);
  const shiftsService = new ShiftsService(new CryptoService());
  const retailService = new RetailService(idempotency, inventoryService);
  const fashionService = new FashionService(idempotency, inventoryService);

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
      tenantId: 'demo-retail-fashion-tenant',
      subdomain: 'demo-fashion',
      businessName: 'Colombo Apparel & Retail',
      environment: 'DEMO',
      productEditionCode: 'fashion',
      enabledModules: [
        'core.pos',
        'core.catalogue',
        'core.inventory',
        'core.customers',
        'core.shifts',
        'core.returns',
        'retail.promotions',
        'fashion.variants',
      ],
      currencyCode: 'LKR',
      timezone: 'Asia/Colombo',
      databaseRef: 'demo_tenant',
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
      sessionId: 'rf-test-session',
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

  it('Retail POS: Bulk CSV preview detects duplicates -> atomic idempotent commit -> barcode labels -> BOGO/Coupon/CustomerPrice promotions -> Gift Voucher & Loyalty integrity', async () => {
    const { warehouse, uom, user } = await loadContext();
    const ts = Date.now();
    const sku1 = `RET-TEA-${ts}`;
    const bc1 = `890${ts.toString().slice(-10)}`;

    const csv = [
      'name,sku,barcode,cost,price,stock',
      `Ceylon Gold Tea 250g,${sku1},${bc1},400.00,1000.00,15`,
      `Duplicate SKU Row,${sku1},8909999999999,400.00,1000.00,5`,
    ].join('\n');

    const mapping = {
      nameColumn: 'name',
      skuColumn: 'sku',
      barcodeColumn: 'barcode',
      costColumn: 'cost',
      sellingPriceColumn: 'price',
      openingStockColumn: 'stock',
    };

    const preview = await retailService.previewProductImport(db, { csvContent: csv, mapping });
    expect(preview.validCount).toBe(1);
    expect(preview.errorCount).toBe(1);
    expect(preview.errorReportCsv).toContain('Duplicate SKU');

    const committed = await retailService.commitProductImport({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `imp-${ts}`,
        warehouseId: warehouse.id,
        unitOfMeasureId: uom.id,
        csvContent: csv,
        mapping,
      },
    });
    expect(committed.data.importedCount).toBe(1);

    const variant = await db.productVariant.findUniqueOrThrow({ where: { sku: sku1 } });
    const labels = await retailService.generateBarcodeLabels(db, 'Colombo Retail', 'LKR', {
      items: [{ variantId: variant.id, copies: 2 }],
    });
    expect(labels.labelCount).toBe(2);
    expect(labels.html).toContain(sku1);

    // Server-side BOGO promotion (Buy 2 Get 1 Free) on 3 units @ LKR 1000 -> LKR 1000 discount
    await retailService.createPromotion({
      db,
      actorUserId: user.id,
      input: {
        code: `BOGO-${ts.toString().slice(-5)}`,
        name: 'Buy 2 Get 1 Free Tea',
        type: 'BOGO',
        priority: 5,
        stackable: false,
        buyQty: 2,
        getQty: 1,
        targetVariantId: variant.id,
      },
    });
    const evalRes = await retailService.evaluatePromotions(db, {
      lines: [{ variantId: variant.id, quantityDecimal: '3' }],
    });
    expect(evalRes.totalGrossMinor).toBe(300000);
    expect(evalRes.totalDiscountMinor).toBe(100000);
    expect(evalRes.totalNetMinor).toBe(200000);

    // Gift Voucher: issue LKR 5000 -> redeem LKR 2000 -> reject LKR 4000 -> redeem remaining LKR 3000 -> REDEEMED
    const voucher = (await retailService.issueGiftVoucher({
      db,
      actorUserId: user.id,
      input: { amountMinor: 500000 },
    })) as unknown as { code: string; balanceMinor: number };

    const r1 = (await retailService.redeemGiftVoucher({
      db,
      actorUserId: user.id,
      input: { idempotencyKey: `gv-1-${ts}`, code: voucher.code, amountMinor: 200000 },
    })) as unknown as { data: { balanceMinor: number; status: string } };
    expect(r1.data.balanceMinor).toBe(300000);
    expect(r1.data.status).toBe('ACTIVE');

    await expect(
      retailService.redeemGiftVoucher({
        db,
        actorUserId: user.id,
        input: { idempotencyKey: `gv-over-${ts}`, code: voucher.code, amountMinor: 400000 },
      }),
    ).rejects.toThrow();

    const r2 = (await retailService.redeemGiftVoucher({
      db,
      actorUserId: user.id,
      input: { idempotencyKey: `gv-2-${ts}`, code: voucher.code, amountMinor: 300000 },
    })) as unknown as { data: { balanceMinor: number; status: string } };
    expect(r2.data.balanceMinor).toBe(0);
    expect(r2.data.status).toBe('REDEEMED');

    // Loyalty Points: earn 120 -> reject redeeming 200 -> redeem 50 -> balance 70
    const cust = await db.customer.create({
      data: { code: `LOY-${ts.toString().slice(-5)}`, name: 'Loyalty Shopper', phone: '0773334455' },
    });
    await retailService.adjustLoyaltyPoints({
      db,
      actorUserId: user.id,
      input: { customerId: cust.id, pointsDelta: 120, reason: 'Invoice earn' },
    });
    await expect(
      retailService.adjustLoyaltyPoints({
        db,
        actorUserId: user.id,
        input: { customerId: cust.id, pointsDelta: -200, reason: 'Over-redemption' },
      }),
    ).rejects.toThrow();
    const loyAfter = (await retailService.adjustLoyaltyPoints({
      db,
      actorUserId: user.id,
      input: { customerId: cust.id, pointsDelta: -50, reason: 'Reward redemption' },
    })) as unknown as { balanceAfter: number };
    expect(loyAfter.balanceAfter).toBe(70);
  });

  it('Fashion POS: Parent Style Size x Colour Matrix -> Sell Variant M/Navy -> Exchange for L/White with Price Diff -> Verify Both Balances + Layaway + Commission Reversal + Sell-Through', async () => {
    const { branch, warehouse, terminal, shift, uom, tenant, user } = await loadContext();
    const ts = Date.now();

    const col = (await fashionService.createCollection({
      db,
      actorUserId: user.id,
      input: {
        code: `AVR-${ts.toString().slice(-5)}`,
        name: 'Avurudu Linen 2026',
        season: 'Avurudu 2026',
        markdownBps: 0,
        isClearance: false,
      },
    })) as unknown as { id: string };

    const matrix = (await fashionService.createStyleMatrix({
      db,
      actorUserId: user.id,
      input: {
        styleName: `Linen Kurta ${ts}`,
        skuPrefix: `KRT${ts.toString().slice(-4)}`,
        brandName: 'Ceylon Loom',
        collectionId: col.id,
        unitOfMeasureId: uom.id,
        warehouseId: warehouse.id,
        material: '100% Handloom Cotton',
        costMinor: 150000,
        sellingPriceMinor: 350000,
        sizes: ['M', 'L'],
        colours: ['Navy', 'White'],
        openingQtyPerVariant: '5',
      },
    })) as unknown as {
      variants: Array<{ id: string; sku: string; attributes: Record<string, string> }>;
    };
    expect(matrix.variants).toHaveLength(4);

    const varM = matrix.variants.find(
      (v) => v.attributes['size'] === 'M' && v.attributes['colour'] === 'Navy',
    )!;
    const varL = matrix.variants.find(
      (v) => v.attributes['size'] === 'L' && v.attributes['colour'] === 'White',
    )!;

    // Make Size L/White LKR 4000 so exchange produces +LKR 500 price difference
    await db.productVariant.update({
      where: { id: varL.id },
      data: { sellingPriceMinor: 400000n },
    });

    const cust = await db.customer.create({
      data: { code: `FASH-${ts.toString().slice(-5)}`, name: 'Fashion Guest', phone: '0774445566' },
    });

    // Sell 1 x M/Navy -> balance goes 5 -> 4
    const saleRes = (await salesService.checkout({
      db,
      tenant,
      user,
      input: {
        idempotencyKey: `fash-sale-${ts}`,
        branchId: branch.id,
        warehouseId: warehouse.id,
        terminalId: terminal.id,
        registerShiftId: shift.id,
        customerId: cust.id,
        holdOnly: false,
        invoiceDiscount: { type: 'NONE' },
        serviceChargeBps: 0,
        cashRoundingUnitMinor: 0,
        lines: [{ variantId: varM.id, quantityDecimal: '1', discount: { type: 'NONE' } }],
        payments: [{ method: 'CASH', amountMinor: 350000, tenderedMinor: 350000 }],
      },
    })) as unknown as { data: { id: string; lines: Array<{ id: string }> } };

    // Exchange 1 x M/Navy for 1 x L/White -> M/Navy returns 4 -> 5, L/White drops 5 -> 4, priceDiff = +50000 minor (+LKR 500)
    const exRes = (await fashionService.processVariantExchange({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `fash-ex-${ts}`,
        originalSaleId: saleRes.data.id,
        returnedSaleLineId: saleRes.data.lines[0]!.id,
        replacementVariantId: varL.id,
        warehouseId: warehouse.id,
        quantityDecimal: '1',
        settlementMethod: 'CASH',
        reason: 'Customer needed Size L in White',
      },
    })) as unknown as { data: { priceDiffMinor: number } };
    expect(exRes.data.priceDiffMinor).toBe(50000);

    const [balM, balL] = await Promise.all([
      db.inventoryBalance.findUniqueOrThrow({
        where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: varM.id } },
      }),
      db.inventoryBalance.findUniqueOrThrow({
        where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: varL.id } },
      }),
    ]);
    expect(Number(balM.quantityOnHand)).toBe(5);
    expect(Number(balL.quantityOnHand)).toBe(4);

    // Double exchange of the same invoice line must be REJECTED
    await expect(
      fashionService.processVariantExchange({
        db,
        actorUserId: user.id,
        input: {
          idempotencyKey: `fash-ex-dup-${ts}`,
          originalSaleId: saleRes.data.id,
          returnedSaleLineId: saleRes.data.lines[0]!.id,
          replacementVariantId: varL.id,
          warehouseId: warehouse.id,
          quantityDecimal: '1',
          settlementMethod: 'CASH',
          reason: 'Illegal duplicate exchange',
        },
      }),
    ).rejects.toThrow();

    // Layaway reservation reserves 2 units of varL and releases cleanly on cancel
    const hold = (await fashionService.createProductReservation({
      db,
      actorUserId: user.id,
      input: {
        branchId: branch.id,
        warehouseId: warehouse.id,
        variantId: varL.id,
        customerId: cust.id,
        quantityDecimal: '2',
        depositMinor: 100000,
        holdDays: 7,
      },
    })) as unknown as { id: string };
    const balReserved = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: varL.id } },
    });
    expect(Number(balReserved.quantityReserved)).toBe(2);

    await fashionService.updateReservationStatus({
      db,
      reservationId: hold.id,
      status: 'CANCELLED',
      actorUserId: user.id,
    });
    const balReleased = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: varL.id } },
    });
    expect(Number(balReleased.quantityReserved)).toBe(0);

    // Commission earned & reversed on return
    const comm = (await fashionService.recordSalesCommission({
      db,
      actorUserId: user.id,
      input: { saleId: saleRes.data.id, staffUserId: user.id, rateBps: 500 },
    })) as unknown as { id: string; commissionMinor: number };
    expect(comm.commissionMinor).toBe(17500);

    const rev = (await fashionService.reverseCommission(db, comm.id)) as unknown as {
      commissionMinor: number;
      status: string;
    };
    expect(rev.commissionMinor).toBe(-17500);
    expect(rev.status).toBe('REVERSED');

    // Fashion sell-through & collection ageing report
    const report = await fashionService.getFashionAnalyticsReport(db, warehouse.id);
    expect(report.collections.some((c) => c.id === col.id)).toBe(true);

    // Real Excel (.xlsx) import + Checkout with live Promotion, Gift Voucher redemption, Loyalty earning + Return auto-reversal of Loyalty & Commission + Layaway Settlement
    const xlsxSku = `XLSX-ITEM-${ts}`;
    const xlsxB64 = buildMinimalXlsxBase64([
      ['name', 'sku', 'cost', 'price', 'stock'],
      ['Ceylon Cinnamon 100g', xlsxSku, '500.00', '1000.00', '20'],
    ]);
    const xlsxPreview = await retailService.previewProductImport(db, {
      xlsxBase64: xlsxB64,
      mapping: {
        nameColumn: 'name',
        skuColumn: 'sku',
        costColumn: 'cost',
        sellingPriceColumn: 'price',
        openingStockColumn: 'stock',
      },
    });
    expect(xlsxPreview.validCount).toBe(1);

    await retailService.commitProductImport({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `xlsx-imp-${ts}`,
        warehouseId: warehouse.id,
        unitOfMeasureId: uom.id,
        xlsxBase64: xlsxB64,
        mapping: {
          nameColumn: 'name',
          skuColumn: 'sku',
          costColumn: 'cost',
          sellingPriceColumn: 'price',
          openingStockColumn: 'stock',
        },
      },
    });
    const xlsxVariant = await db.productVariant.findUniqueOrThrow({ where: { sku: xlsxSku } });

    // Customer-specific price (LKR 900 instead of 1000) + Gift Voucher checkout + Auto Loyalty Earn + Commission Earn
    await retailService.setCustomerPrice({
      db,
      actorUserId: user.id,
      input: { customerId: cust.id, variantId: xlsxVariant.id, priceMinor: 90000 },
    });
    const gv = (await retailService.issueGiftVoucher({
      db,
      actorUserId: user.id,
      input: { amountMinor: 200000, customerId: cust.id },
    })) as unknown as { code: string };

    const promoSale = (await salesService.checkout({
      db,
      tenant,
      user,
      input: {
        idempotencyKey: `checkout-promo-${ts}`,
        branchId: branch.id,
        warehouseId: warehouse.id,
        terminalId: terminal.id,
        registerShiftId: shift.id,
        customerId: cust.id,
        applyPromotions: true,
        redeemLoyaltyPoints: 0,
        salesRepId: user.id,
        commissionRateBps: 500,
        holdOnly: false,
        invoiceDiscount: { type: 'NONE' },
        serviceChargeBps: 0,
        cashRoundingUnitMinor: 0,
        lines: [{ variantId: xlsxVariant.id, quantityDecimal: '2', discount: { type: 'NONE' } }],
        payments: [{ method: 'GIFT_VOUCHER', amountMinor: 180000, voucherCode: gv.code }],
      },
    })) as unknown as { data: { id: string; grandTotalMinor: number; lines: Array<{ id: string }> } };
    expect(promoSale.data.grandTotalMinor).toBe(180000);

    const gvAfter = await db.giftVoucher.findUniqueOrThrow({ where: { code: gv.code } });
    expect(Number(gvAfter.balanceMinor)).toBe(20000);

    const custEarned = await db.customer.findUniqueOrThrow({ where: { id: cust.id } });
    // 35 pts from earlier LKR 3,500 fashion sale + 18 pts from LKR 1,800 promo/voucher sale = 53 pts
    expect(custEarned.loyaltyPoints).toBe(53);

    // Return full LKR 1,800 sale via STORE_CREDIT -> reverses 18 pts back to 35, credits storeCreditMinor 180000, reverses commission automatically
    await returnsService.processReturn({
      db,
      actorUserId: user.id,
      input: {
        idempotencyKey: `ret-rev-${ts}`,
        originalSaleId: promoSale.data.id,
        warehouseId: warehouse.id,
        reason: 'Full return verifying loyalty, store credit and commission auto-reversal',
        refundMethod: 'STORE_CREDIT',
        lines: [
          {
            saleLineId: promoSale.data.lines[0]!.id,
            quantityDecimal: '2',
            disposition: 'RESTOCKABLE',
          },
        ],
      },
    });
    const custAfterReturn = await db.customer.findUniqueOrThrow({ where: { id: cust.id } });
    expect(custAfterReturn.loyaltyPoints).toBe(35);
    expect(Number(custAfterReturn.storeCreditMinor)).toBe(180000);

    const reversedComms = await db.salesCommission.findMany({
      where: { saleId: promoSale.data.id, status: 'REVERSED' },
    });
    expect(reversedComms.length).toBeGreaterThanOrEqual(2); // original marked REVERSED + negative reversal row

    // Layaway settlement deducts stock & completes hold
    const holdSettle = (await fashionService.createProductReservation({
      db,
      actorUserId: user.id,
      input: {
        branchId: branch.id,
        warehouseId: warehouse.id,
        variantId: varL.id,
        customerId: cust.id,
        quantityDecimal: '1',
        depositMinor: 100000,
        holdDays: 7,
      },
    })) as unknown as { id: string };
    const beforeSettleBal = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: varL.id } },
    });
    const settled = (await fashionService.settleProductReservation({
      db,
      reservationId: holdSettle.id,
      actorUserId: user.id,
      input: {
        idempotencyKey: `lay-settle-${ts}`,
        paymentMethod: 'CASH',
        balancePaidMinor: 300000,
      },
    })) as unknown as { data: { status: string } };
    expect(settled.data.status).toBe('COMPLETED');
    const afterSettleBal = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: varL.id } },
    });
    expect(Number(afterSettleBal.quantityReserved)).toBe(0);
    expect(Number(beforeSettleBal.quantityOnHand) - Number(afterSettleBal.quantityOnHand)).toBe(1);
  });
});
