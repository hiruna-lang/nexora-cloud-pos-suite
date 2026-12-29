import { TenantPrismaClient } from '@nexora/db-tenant';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_CODES } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { CryptoService } from '../common/crypto/crypto.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { InventoryService } from '../modules/inventory/inventory.service';
import { AutoPartsService } from '../modules/industries/auto-parts/auto-parts.service';
import { BookshopService } from '../modules/industries/bookshop/bookshop.service';
import { CosmeticsService } from '../modules/industries/cosmetics/cosmetics.service';
import { MobileService } from '../modules/industries/mobile/mobile.service';
import { ReturnsService } from '../modules/returns/returns.service';
import { SalesService } from '../modules/sales/sales.service';
import { ShiftsService } from '../modules/shifts/shifts.service';

/**
 * Live Docker PostgreSQL 16 Acceptance & Concurrency Suite:
 * - STEP 1: Configurable loyalty earn rate (TenantSettings.loyaltyEarnPerMinor) + proportional return reversal
 * - Product 06 (Mobile & Electronics POS): Dual-IMEI intake, concurrent dual-cashier sale lock (1 succeeds / 1 fails),
 *   warranty certificate, installment overpayment block, plaintext device passcode rejection, repair parts & profitability
 * - Product 12 (Auto Parts POS): OEM/interchange search, verified vehicle fitment, refundable core deposits & analytics
 * - Product 13 (Bookshop POS): Strict ISBN-13 validation + barcode linking, school booklist bundles,
 *   strictly segregated publisher consignment stock (never mutating owned InventoryBalance)
 * - Product 14 (Cosmetics POS): Shade/PAO metadata, beauty profiles, segregated non-sellable tester stock & consumption
 */
const dbUrl = process.env['TEST_TENANT_DATABASE_URL'];
const describeLive = dbUrl ? describe : describe.skip;

describeLive('Products 06 (Mobile), 12 (Auto Parts), 13 (Bookshop) & 14 (Cosmetics) Live PG Suite', () => {
  const db = dbUrl
    ? new TenantPrismaClient({ datasources: { db: { url: dbUrl } } })
    : (null as unknown as TenantPrismaClient);

  const crypto = new CryptoService();
  const idempotency = new IdempotencyService(crypto);
  const inventoryService = new InventoryService(idempotency);
  const salesService = new SalesService(idempotency, inventoryService);
  const returnsService = new ReturnsService(idempotency, inventoryService);
  const shiftsService = new ShiftsService(new CryptoService());
  const mobileService = new MobileService(idempotency, inventoryService);
  const autoPartsService = new AutoPartsService();
  const bookshopService = new BookshopService();
  const cosmeticsService = new CosmeticsService(idempotency, inventoryService);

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
    const supplier = await db.supplier.findFirstOrThrow();

    const tenant: TenantContext = {
      tenantId: 'demo-wave1-tenant',
      subdomain: 'demo-mobile',
      businessName: 'Nexora Wave 1 Verification (Demo)',
      environment: 'DEMO',
      productEditionCode: 'mobile',
      enabledModules: [
        'core.pos',
        'core.catalogue',
        'core.inventory',
        'core.purchasing',
        'core.customers',
        'core.shifts',
        'mobile.imei',
        'mobile.repairs',
        'auto_parts.fitment',
        'bookshop.isbn',
        'bookshop.consignment',
        'cosmetics.testers',
      ],
      currencyCode: 'LKR',
      timezone: 'Asia/Colombo',
      databaseRef: 'demo_wave1',
      isDemo: true,
    };

    const user: AuthenticatedUser = {
      id: userRow.id,
      email: userRow.email,
      fullName: userRow.fullName,
      roles: [ROLE_CODES.BUSINESS_OWNER],
      permissions: [...DEFAULT_ROLE_PERMISSIONS.BUSINESS_OWNER],
      branchIds: [branch.id],
      mfaVerified: true,
      sessionId: 'wave1-test-session',
      tenantId: tenant.tenantId,
    };

    const warehouse = branch.warehouses[0]!;
    const terminal = branch.terminals[0]!;
    const shift =
      (await db.registerShift.findFirst({ where: { terminalId: terminal.id, status: 'OPEN' } })) ??
      (await shiftsService.openShift({
        db,
        actorUserId: user.id,
        input: { branchId: branch.id, terminalId: terminal.id, openingFloatMinor: 100_000 },
      }));

    return { branch, warehouse, terminal, shift, user, tenant, uom, supplier };
  }

  it('Product 06 (Mobile): enforces dual-IMEI uniqueness, row-locked single sale under concurrency, and blocks plaintext passcodes', async () => {
    const ctx = await loadContext();
    const tag = Date.now().toString(36).toUpperCase();

    const customer = await db.customer.create({
      data: {
        code: `MOB-C-${tag}`,
        name: `Mobile Customer ${tag}`,
        phone: `+9477${Math.floor(1000000 + Math.random() * 8999999)}`,
      },
    });

    const phoneProduct = await db.product.create({
      data: {
        name: `Galaxy S24 256GB ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        trackSerials: true,
        variants: {
          create: {
            sku: `MOB-S24-${tag}`,
            name: `Galaxy S24 256GB Onyx Black`,
            costMinor: 180_000_00n,
            sellingPriceMinor: 225_000_00n,
          },
        },
      },
      include: { variants: true },
    });
    const phoneVariant = phoneProduct.variants[0]!;

    const partProduct = await db.product.create({
      data: {
        name: `OLED Display Module ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `PART-OLED-${tag}`,
            name: `OLED Display Module`,
            costMinor: 12_000_00n,
            sellingPriceMinor: 18_500_00n,
          },
        },
      },
      include: { variants: true },
    });
    const partVariant = partProduct.variants[0]!;

    await db.$transaction((tx) =>
      inventoryService.applyStockDeltaTx({
        tx,
        warehouseId: ctx.warehouse.id,
        variantId: partVariant.id,
        quantityDeltaDecimal: '3',
        movementType: 'OPENING',
        unitCostMinor: 12_000_00,
        allowNegativeStock: false,
        notes: 'Opening spare parts stock',
        actorUserId: ctx.user.id,
      }),
    );

    const imei1 = `359001${tag.slice(-6)}01`;
    const imei2 = `359001${tag.slice(-6)}02`;

    const receivedRes = await mobileService.receiveSerialisedDevice({
      db,
      actorUserId: ctx.user.id,
      input: {
        idempotencyKey: `mob-rcv-${tag}`,
        warehouseId: ctx.warehouse.id,
        variantId: phoneVariant.id,
        serialNumber: imei1,
        imeiTwo: imei2,
        condition: 'BRAND_NEW',
        supplierId: ctx.supplier.id,
        purchaseCostMinor: 180_000_00,
      },
    });
    const received = receivedRes.data;

    // Duplicate IMEI-2 must be strictly rejected
    await expect(
      mobileService.receiveSerialisedDevice({
        db,
        actorUserId: ctx.user.id,
        input: {
          idempotencyKey: `mob-rcv-dup-${tag}`,
          warehouseId: ctx.warehouse.id,
          variantId: phoneVariant.id,
          serialNumber: imei2,
          condition: 'BRAND_NEW',
          purchaseCostMinor: 180_000_00,
        },
      }),
    ).rejects.toThrow(/already registered/i);

    // Real concurrency race: two cashiers attempt to sell the SAME serialised IMEI simultaneously
    const [r1, r2] = await Promise.allSettled([
      mobileService.sellSerialisedDevice({
        db,
        tenant: ctx.tenant,
        user: ctx.user,
        input: {
          idempotencyKey: `mob-sell-race-a-${tag}`,
          branchId: ctx.branch.id,
          warehouseId: ctx.warehouse.id,
          terminalId: ctx.terminal.id,
          registerShiftId: ctx.shift.id,
          serialId: received.id,
          customerId: customer.id,
          warrantyMonths: 12,
          createInstallmentPlan: {
            downPaymentMinor: 100_000_00,
            installmentCount: 5,
            nextDueDate: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          },
          payments: [{ method: 'CASH', amountMinor: 100_000_00 }],
        },
      }),
      mobileService.sellSerialisedDevice({
        db,
        tenant: ctx.tenant,
        user: ctx.user,
        input: {
          idempotencyKey: `mob-sell-race-b-${tag}`,
          branchId: ctx.branch.id,
          warehouseId: ctx.warehouse.id,
          terminalId: ctx.terminal.id,
          registerShiftId: ctx.shift.id,
          serialId: received.id,
          customerId: customer.id,
          warrantyMonths: 12,
          payments: [{ method: 'CASH', amountMinor: 225_000_00 }],
        },
      }),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const fulfilledRes = fulfilled[0] as PromiseFulfilledResult<{
      replayed: boolean;
      data: {
        warranty: { id: string; warrantyNumber: string } | null;
        installmentPlan: { id: string } | null;
      };
    }>;
    const soldPayload = fulfilledRes.value.data;
    expect(soldPayload.warranty?.warrantyNumber).toMatch(/^WRN-/);

    const cert = await mobileService.renderWarrantyCertificateHtml(db, soldPayload.warranty!.id, true, ctx.user.branchIds);
    const warrantyId=soldPayload.warranty!.id;
    await expect(mobileService.renderWarrantyCertificateHtml(db,warrantyId,true,[])).rejects.toThrow('Warranty not found');
    expect(await mobileService.listWarranties(db,ctx.user.branchIds,imei1)).toHaveLength(1);
    expect(await mobileService.listWarranties(db,[],imei1)).toHaveLength(0);
    const claim=()=>mobileService.processWarrantyClaim({db,warrantyId,branchIds:ctx.user.branchIds,
      actorUserId:ctx.user.id,input:{status:'CLAIMED',claimNotes:'Screen stopped responding'}});
    const claims=await Promise.allSettled([claim(),claim()]);
    expect(claims.filter(c=>c.status==='fulfilled')).toHaveLength(1);
    expect(await db.auditEvent.count({where:{entityId:warrantyId,action:'MOBILE.WARRANTY_CLAIM_PROCESSED'}})).toBe(1);
    expect(cert.html).toContain(imei1);
    expect(cert.html).toContain('DEMONSTRATION WARRANTY CERTIFICATE');

    // Stock on hand must be exactly 0 (never negative)
    const bal = await db.inventoryBalance.findUnique({
      where: { warehouseId_variantId: { warehouseId: ctx.warehouse.id, variantId: phoneVariant.id } },
    });
    expect(Number(bal?.quantityOnHand.toString() ?? '0')).toBe(0);

    // Plaintext device unlock passcode MUST be rejected in repair notes
    await expect(
      mobileService.createRepairJobCard({
        db,
        actorUserId: ctx.user.id,
        input: {
          branchId: ctx.branch.id,
          warehouseId: ctx.warehouse.id,
          customerId: customer.id,
          deviceBrand: 'Apple',
          deviceModel: 'iPhone 14',
          conditionAtIntake: 'Scratched bezel, passcode: 458912',
          reportedProblem: 'Battery draining quickly',
          advanceDepositMinor: 2000_00,
        },
      }),
    ).rejects.toThrow(/passcodes/i);

    // Valid repair job + spare parts consumption + profitability report
    const job = await mobileService.createRepairJobCard({
      db,
      actorUserId: ctx.user.id,
      input: {
        branchId: ctx.branch.id,
        warehouseId: ctx.warehouse.id,
        customerId: customer.id,
        deviceBrand: 'Samsung',
        deviceModel: 'Galaxy S23',
        serialOrImei: imei1,
        conditionAtIntake: 'Cracked outer display glass',
        reportedProblem: 'Touch digitizer unresponsive',
        advanceDepositMinor: 5000_00,
      },
    });

    await mobileService.consumeRepairPart({
      db,
      jobId: job.id,
      actorUserId: ctx.user.id,
      input: {
        idempotencyKey: `mob-part-use-${tag}`,
        variantId: partVariant.id,
        quantityDecimal: '1',
        unitChargeMinor: 18_500_00,
      },
    });

    await mobileService.updateRepairJobCard({
      db,
      jobId: job.id,
      actorUserId: ctx.user.id,
      input: {
        diagnosisNotes: 'Replaced damaged OLED assembly and recalibrated touch sensor',
        laborChargeMinor: 4_500_00,
        additionalPaymentMinor: 18_000_00,
        status: 'COLLECTED',
        collectedByName: customer.name,
      },
    });

    const profit = await mobileService.getRepairProfitabilityReport(db, ctx.branch.id);
    expect(profit.totalJobs).toBeGreaterThanOrEqual(1);
    expect(profit.totalRevenueMinor).toBeGreaterThanOrEqual(23_000_00);
    expect(profit.grossProfitMinor).toBeGreaterThan(0);
  });

  it('Product 12 (Auto Parts): verified vehicle fitment search, OEM interchange lookup & refundable core deposit protection', async () => {
    const ctx = await loadContext();
    const tag = Date.now().toString(36).toUpperCase();

    const workshop = await db.customer.create({
      data: {
        code: `AP-WS-${tag}`,
        name: `Colombo Motors Workshop ${tag}`,
        phone: `+9471${Math.floor(1000000 + Math.random() * 8999999)}`,
      },
    });

    const part = await db.product.create({
      data: {
        name: `Front Brake Pad Set ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `AP-BP-${tag}`,
            name: `Front Brake Pad Set`,
            costMinor: 4_800_00n,
            sellingPriceMinor: 7_500_00n,
          },
        },
      },
      include: { variants: true },
    });

    const spec = await autoPartsService.upsertAutoPartSpec({
      db,
      actorUserId: ctx.user.id,
      input: {
        productId: part.id,
        oemNumber: `04465-52320-${tag}`,
        manufacturerCode: `AKEBONO-${tag}`,
        alternativeNumbers: [`DB1482-${tag}`, `GDB3429-${tag}`],
        grade: 'GENUINE_OEM',
        shelfBin: 'B-04-C',
        hasCoreExchange: true,
        coreDepositMinor: 3_500_00,
      },
    });

    await autoPartsService.addVerifiedVehicleFitment({
      db,
      actorUserId: ctx.user.id,
      input: {
        autoPartSpecId: spec.id,
        make: 'Toyota',
        model: `Axio NZE161 ${tag}`,
        yearFrom: 2012,
        yearTo: 2020,
        engineCode: '1NZ-FE',
        verifiedSource: 'Toyota EPC Verified Catalogue',
      },
    });

    // Search by alternative interchange number
    const byAlt = await autoPartsService.searchParts(db, { query: `DB1482-${tag}` });
    expect(byAlt).toHaveLength(1);
    expect(byAlt[0]!.shelfBin).toBe('B-04-C');

    // Search by verified vehicle make/model/year
    const byVehicle = await autoPartsService.searchParts(db, {
      make: 'Toyota',
      model: `Axio NZE161 ${tag}`,
      year: 2017,
    });
    expect(byVehicle).toHaveLength(1);

    // Core exchange deposit held -> returned -> double refund blocked
    const core = await autoPartsService.createCoreExchange({
      db,
      actorUserId: ctx.user.id,
      input: {
        customerId: workshop.id,
        variantId: part.variants[0]!.id,
        depositMinor: 3_500_00,
      },
    });

    const report=await autoPartsService.getSlowMovingAndProfitabilityReport(db,[ctx.branch.id]);
    expect(report.profitability.length).toBeGreaterThan(0);
    const denied=await autoPartsService.getSlowMovingAndProfitabilityReport(db,[]);
    expect(denied.profitability.every(p=>p.revenueMinor===0 && p.cogsMinor===0)).toBe(true);

    const refund = () => autoPartsService.returnCoreAndRefundDeposit({
      db,
      exchangeId: core.id,
      creditToStoreAccount: true,
      actorUserId: ctx.user.id,
    });
    const refunds = await Promise.allSettled([refund(),refund()]);
    expect(refunds.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect((await db.coreExchangeRecord.findUniqueOrThrow({where:{id:core.id}})).status).toBe('RETURNED_REFUNDED');

    const workshopAfter = await db.customer.findUniqueOrThrow({ where: { id: workshop.id } });
    expect(Number(workshopAfter.storeCreditMinor)).toBe(3_500_00);

    await expect(
      autoPartsService.returnCoreAndRefundDeposit({
        db,
        exchangeId: core.id,
        creditToStoreAccount: true,
        actorUserId: ctx.user.id,
      }),
    ).rejects.toThrow(/already in status/i);
  });

  it('Product 13 (Bookshop): validates ISBN-13 check digits, school booklists & segregates publisher consignment stock', async () => {
    const ctx = await loadContext();
    const tag = Date.now().toString(36).toUpperCase();

    const book = await db.product.create({
      data: {
        name: `Gamperaliya Classic Edition ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `BK-GAMP-${tag}`,
            name: `Gamperaliya Paperback`,
            costMinor: 650_00n,
            sellingPriceMinor: 950_00n,
          },
        },
      },
      include: { variants: true },
    });
    const variant = book.variants[0]!;

    // Invalid ISBN-13 check digit must be rejected
    await expect(
      bookshopService.upsertBookMetadata({
        db,
        actorUserId: ctx.user.id,
        input: {
          productId: book.id,
          isbn13: '9780141036149',
          author: 'Martin Wickramasinghe',
          publisher: 'Sarasa Publishers',
          language: 'Sinhala',
          isStationery: false,
        },
      }),
    ).rejects.toThrow(/Invalid ISBN-13/i);

    // Valid unique ISBN-13 (generate deterministic valid EAN-13 starting with 978)
    const base12 = `978955${String(Date.now()).slice(-6)}`;
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += Number(base12[i]) * (i % 2 === 0 ? 1 : 3);
    }
    const validIsbn13 = `${base12}${(10 - (sum % 10)) % 10}`;

    const meta = await bookshopService.upsertBookMetadata({
      db,
      actorUserId: ctx.user.id,
      input: {
        productId: book.id,
        isbn13: validIsbn13,
        author: 'Martin Wickramasinghe',
        publisher: 'Sarasa Publishers',
        schoolGrade: 'Grade 10',
        subject: 'Sinhala Literature',
        language: 'Sinhala',
        isStationery: false,
      },
    });
    expect(meta.isbn13).toBe(validIsbn13);

    // School booklist bundle
    const booklist = await bookshopService.createSchoolBooklist({
      db,
      actorUserId: ctx.user.id,
      input: {
        code: `BL-G10-${tag}`,
        name: `Grade 10 Literature Pack ${tag}`,
        schoolGrade: 'Grade 10',
        academicYear: '2026',
        items: [{ variantId: variant.id, quantity: 2 }],
      },
    });
    expect(booklist.items).toHaveLength(1);

    // Segregated Consignment Stock: MUST NOT touch owned InventoryBalance!
    const consignment = await bookshopService.receiveConsignmentStock({
      db,
      actorUserId: ctx.user.id,
      input: {
        supplierId: ctx.supplier.id,
        warehouseId: ctx.warehouse.id,
        variantId: variant.id,
        quantityDecimal: '10',
        unitCostMinor: 600_00,
      },
    });

    const ownedBalance = await db.inventoryBalance.findUnique({
      where: { warehouseId_variantId: { warehouseId: ctx.warehouse.id, variantId: variant.id } },
    });
    expect(ownedBalance).toBeNull();

    // Sell 4, return 6 unsold, settle 4 -> exact LKR 2,400 payable, status becomes SETTLED
    await bookshopService.recordConsignmentSale({
      db,
      consignmentId: consignment.id,
      actorUserId: ctx.user.id,
      input: { quantityDecimal: '4' },
    });
    await bookshopService.returnUnsoldConsignment({
      db,
      consignmentId: consignment.id,
      actorUserId: ctx.user.id,
      input: { quantityDecimal: '6' },
    });
    const settled = await bookshopService.settleConsignment({
      db,
      consignmentId: consignment.id,
      actorUserId: ctx.user.id,
      input: { quantityDecimal: '4' },
    });
    expect(settled.settlementAmountMinor).toBe(2_400_00);
    expect(settled.consignment.status).toBe('SETTLED');

    // Over-settlement must fail
    await expect(
      bookshopService.settleConsignment({
        db,
        consignmentId: consignment.id,
        actorUserId: ctx.user.id,
        input: { quantityDecimal: '1' },
      }),
    ).rejects.toThrow(/only 0(?:\.0+)? sold copies remain unsettled/i);
  });

  it('Product 14 (Cosmetics) + STEP 1 Loyalty Config: segregates tester stock and honors configurable loyalty rate', async () => {
    const ctx = await loadContext();
    const tag = Date.now().toString(36).toUpperCase();

    const lipstick = await db.product.create({
      data: {
        name: `Velvet Matte Lip Tint ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `COS-LIP-${tag}`,
            name: `Velvet Matte — Ruby 04`,
            costMinor: 1_200_00n,
            sellingPriceMinor: 2_500_00n,
          },
        },
      },
      include: { variants: true },
    });
    const variant = lipstick.variants[0]!;

    await cosmeticsService.upsertCosmeticsSpec({
      db,
      actorUserId: ctx.user.id,
      input: {
        productId: lipstick.id,
        shadeName: 'Ruby 04',
        shadeHex: '#C83E4D',
        skinType: 'Normal / Dry',
        paoMonths: 12,
        packSizeLabel: '4.5ml',
      },
    });

    await db.$transaction((tx) =>
      inventoryService.applyStockDeltaTx({
        tx,
        warehouseId: ctx.warehouse.id,
        variantId: variant.id,
        quantityDeltaDecimal: '5',
        movementType: 'OPENING',
        unitCostMinor: 1_200_00,
        allowNegativeStock: false,
        notes: 'Opening cosmetics stock',
        actorUserId: ctx.user.id,
      }),
    );

    // Move 2 units OUT of sellable stock into strictly non-sellable TESTER stock
    await cosmeticsService.transferToTesterStock({
      db,
      actorUserId: ctx.user.id,
      input: {
        idempotencyKey: `cos-tst-${tag}`,
        warehouseId: ctx.warehouse.id,
        variantId: variant.id,
        stockKind: 'TESTER',
        quantityDecimal: '2',
        notes: 'Flagship makeup counter tester',
      },
    });

    const sellableAfter = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: ctx.warehouse.id, variantId: variant.id } },
    });
    expect(Number(sellableAfter.quantityOnHand.toString())).toBe(3);

    // Consume 1 tester unit -> 1 left on hand, 1 consumed; consuming 2 more must fail
    const consumed = await cosmeticsService.consumeTesterStock({
      db,
      actorUserId: ctx.user.id,
      input: {
        warehouseId: ctx.warehouse.id,
        variantId: variant.id,
        stockKind: 'TESTER',
        quantityDecimal: '1',
      },
    });
    expect(Number(consumed.quantityOnHand.toString())).toBe(1);
    expect(Number(consumed.consumedQty.toString())).toBe(1);

    await expect(
      cosmeticsService.consumeTesterStock({
        db,
        actorUserId: ctx.user.id,
        input: {
          warehouseId: ctx.warehouse.id,
          variantId: variant.id,
          stockKind: 'TESTER',
          quantityDecimal: '2',
        },
      }),
    ).rejects.toThrow(/exceeds available TESTER stock/i);

    // STEP 1 Verification: Configurable TenantSettings.loyaltyEarnPerMinor = 5000 (1 pt / LKR 50)
    const settings = await db.tenantSettings.findFirstOrThrow();
    const originalRate = settings.loyaltyEarnPerMinor;
    try {
      await db.tenantSettings.update({
        where: { id: settings.id },
        data: { loyaltyEarnPerMinor: 5000 },
      });

      const loyaltyCust = await db.customer.create({
        data: {
          code: `COS-VIP-${tag}`,
          name: `Loyalty Beauty VIP ${tag}`,
          phone: `+9476${Math.floor(1000000 + Math.random() * 8999999)}`,
        },
      });

      const saleRes = await salesService.checkout({
        db,
        tenant: ctx.tenant,
        user: ctx.user,
        input: {
          idempotencyKey: `cos-loy-sale-${tag}`,
          branchId: ctx.branch.id,
          warehouseId: ctx.warehouse.id,
          terminalId: ctx.terminal.id,
          registerShiftId: ctx.shift.id,
          customerId: loyaltyCust.id,
          applyPromotions: false,
          holdOnly: false,
          invoiceDiscount: { type: 'NONE' },
          serviceChargeBps: 0,
          cashRoundingUnitMinor: 0,
          lines: [{ variantId: variant.id, quantityDecimal: '1', discount: { type: 'NONE' } }],
          payments: [{ method: 'CASH', amountMinor: 2_500_00 }],
        },
      });
      const sale = saleRes.data;

      // LKR 2,500 (250,000 minor) / 5,000 = 50 points!
      const custEarned = await db.customer.findUniqueOrThrow({ where: { id: loyaltyCust.id } });
      expect(custEarned.loyaltyPoints).toBe(50);

      // Full return must reverse all 50 points using the same configurable rate
      await returnsService.processReturn({
        db,
        actorUserId: ctx.user.id,
        input: {
          idempotencyKey: `cos-loy-ret-${tag}`,
          originalSaleId: sale.id,
          warehouseId: ctx.warehouse.id,
          registerShiftId: ctx.shift.id,
          reason: 'Customer shade change',
          refundMethod: 'CASH',
          lines: [{ saleLineId: sale.lines[0]!.id, quantityDecimal: '1', disposition: 'RESTOCKABLE' }],
        },
      });

      const custReversed = await db.customer.findUniqueOrThrow({ where: { id: loyaltyCust.id } });
      expect(custReversed.loyaltyPoints).toBe(0);
    } finally {
      await db.tenantSettings.update({
        where: { id: settings.id },
        data: { loyaltyEarnPerMinor: originalRate },
      });
    }
  });
});
