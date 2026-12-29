import { TenantPrismaClient } from '@nexora/db-tenant';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_CODES } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { CryptoService } from '../common/crypto/crypto.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { InventoryService } from '../modules/inventory/inventory.service';
import { BakeryService } from '../modules/industries/bakery/bakery.service';
import { CafeService } from '../modules/industries/cafe/cafe.service';
import { HealthcareService } from '../modules/industries/healthcare/healthcare.service';
import { SalonService } from '../modules/industries/salon/salon.service';
import { SalesService } from '../modules/sales/sales.service';
import { ShiftsService } from '../modules/shifts/shifts.service';

/**
 * Live Docker PostgreSQL 16 Acceptance, Concurrency & Clinical Safety Suite:
 * - Product 08 (Bakery POS): Atomic BOM production batch + zero double-deduction on counter sale + custom cakes
 * - Product 09 (Café & Fast Food POS): Table-free counter queue, collection display, sold-out checkout lock & analytics
 * - Product 10 (Salon & Spa POS): Concurrent chair double-booking lock (pg_advisory_xact_lock), service-only zero stock deduction, packages
 * - Products 11 (Pharmacy POS) & 15 (Clinic & Dispensary — Isolated Dev/Demo): Commercial PRODUCTION boundary block,
 *   FEFO skipping expired/recalled batches, prescription enforcement, zero unsupervised drug substitution,
 *   partial dispensing, privacy-safe queue display, immutable signed encounters + amendments, PHI-free audit logs.
 */
const dbUrl = process.env['TEST_TENANT_DATABASE_URL'];
const describeLive = dbUrl ? describe : describe.skip;

describeLive('Products 08 (Bakery), 09 (Café), 10 (Salon), 11 (Pharmacy) & 15 (Clinic) Live PG Suite', () => {
  const db = dbUrl
    ? new TenantPrismaClient({ datasources: { db: { url: dbUrl } } })
    : (null as unknown as TenantPrismaClient);

  const crypto = new CryptoService();
  const idempotency = new IdempotencyService(crypto);
  const inventoryService = new InventoryService(idempotency);
  const salesService = new SalesService(idempotency, inventoryService);
  const shiftsService = new ShiftsService(new CryptoService());
  const bakeryService = new BakeryService(idempotency, inventoryService);
  const cafeService = new CafeService();
  const salonService = new SalonService(idempotency, inventoryService);
  const healthcareService = new HealthcareService(idempotency, inventoryService);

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
      tenantId: 'demo-wave2-tenant',
      subdomain: 'demo-bakery',
      businessName: 'Nexora Wave 2 Verification (Demo)',
      environment: 'DEMO',
      productEditionCode: 'bakery',
      enabledModules: [
        'core.pos',
        'core.catalogue',
        'core.inventory',
        'core.customers',
        'core.shifts',
        'bakery.production',
        'bakery.custom_orders',
        'cafe.counter_queue',
        'salon.appointments',
        'salon.commissions',
        'pharmacy.batches',
        'pharmacy.prescriptions',
        'clinic.patients',
        'clinic.encounters',
        'clinic.dispensary',
      ],
      currencyCode: 'LKR',
      timezone: 'Asia/Colombo',
      databaseRef: 'demo_wave2',
      isDemo: true,
    };

    const user: AuthenticatedUser = {
      id: userRow.id,
      email: userRow.email,
      fullName: userRow.fullName,
      roles: [ROLE_CODES.BUSINESS_OWNER, ROLE_CODES.DOCTOR, ROLE_CODES.PHARMACIST],
      permissions: [
        ...DEFAULT_ROLE_PERMISSIONS.BUSINESS_OWNER,
        ...DEFAULT_ROLE_PERMISSIONS.DOCTOR,
        ...DEFAULT_ROLE_PERMISSIONS.PHARMACIST,
      ],
      branchIds: [branch.id],
      mfaVerified: true,
      sessionId: 'wave2-test-session',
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

    return { branch, warehouse, terminal, shift, user, tenant, uom };
  }

  it('Product 08 (Bakery): executes atomic BOM production batch without double-deducting raw materials on retail sale', async () => {
    const ctx = await loadContext();
    const tag = Date.now().toString(36).toUpperCase();

    const flour = await db.product.create({
      data: {
        name: `Artisan Wheat Flour ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `BAK-FLR-${tag}`,
            name: `Artisan Wheat Flour 1kg`,
            costMinor: 250_00n,
            sellingPriceMinor: 350_00n,
          },
        },
      },
      include: { variants: true },
    });
    const loaf = await db.product.create({
      data: {
        name: `Sourdough Loaf ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `BAK-LOAF-${tag}`,
            name: `Sourdough Loaf 500g`,
            costMinor: 150_00n,
            sellingPriceMinor: 480_00n,
          },
        },
      },
      include: { variants: true },
    });

    const flourVar = flour.variants[0]!;
    const loafVar = loaf.variants[0]!;

    // Seed 10 kg flour
    await db.$transaction((tx) =>
      inventoryService.applyStockDeltaTx({
        tx,
        warehouseId: ctx.warehouse.id,
        variantId: flourVar.id,
        quantityDeltaDecimal: '10',
        movementType: 'OPENING',
        unitCostMinor: 250_00,
        allowNegativeStock: false,
        actorUserId: ctx.user.id,
      }),
    );

    // BOM: 1 loaf requires 0.5 kg flour
    await db.recipe.create({
      data: {
        variantId: loafVar.id,
        yieldQty: '1',
        deductOnSale: true,
        ingredients: {
          create: [{ ingredientVariantId: flourVar.id, quantityPerYield: '0.5' }],
        },
      },
    });

    // Run production batch: planned 10 loaves (consumes 5 kg flour), actual 9 loaves, 1 loss
    const batchRes = await bakeryService.executeProductionBatch({
      db,
      actorUserId: ctx.user.id,
      input: {
        idempotencyKey: `bak-prd-${tag}`,
        branchId: ctx.branch.id,
        warehouseId: ctx.warehouse.id,
        finishedVariantId: loafVar.id,
        plannedQtyDecimal: '10',
        actualQtyDecimal: '9',
        lossQtyDecimal: '1',
        shelfLifeDays: 3,
      },
    });
    expect(batchRes.data.ingredientCostMinor).toBe(1_250_00); // 5 kg * LKR 250

    const flourAfterBatch = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: ctx.warehouse.id, variantId: flourVar.id } },
    });
    const loafAfterBatch = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: ctx.warehouse.id, variantId: loafVar.id } },
    });
    expect(Number(flourAfterBatch.quantityOnHand.toString())).toBe(5);
    expect(Number(loafAfterBatch.quantityOnHand.toString())).toBe(9);

    // Retail counter sale of 2 loaves MUST deduct finished loaves (9 -> 7) and NOT deduct flour again (remains 5)!
    await salesService.checkout({
      db,
      tenant: ctx.tenant,
      user: ctx.user,
      input: {
        idempotencyKey: `bak-sale-${tag}`,
        branchId: ctx.branch.id,
        warehouseId: ctx.warehouse.id,
        terminalId: ctx.terminal.id,
        registerShiftId: ctx.shift.id,
        applyPromotions: false,
        holdOnly: false,
        invoiceDiscount: { type: 'NONE' },
        serviceChargeBps: 0,
        cashRoundingUnitMinor: 0,
        lines: [{ variantId: loafVar.id, quantityDecimal: '2', discount: { type: 'NONE' } }],
        payments: [{ method: 'CASH', amountMinor: 960_00 }],
      },
    });

    const flourAfterSale = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: ctx.warehouse.id, variantId: flourVar.id } },
    });
    const loafAfterSale = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: ctx.warehouse.id, variantId: loafVar.id } },
    });
    expect(Number(flourAfterSale.quantityOnHand.toString())).toBe(5); // Zero double deduction!
    expect(Number(loafAfterSale.quantityOnHand.toString())).toBe(7);

    // Custom cake order + overpayment block
    const customer = await db.customer.create({
      data: { code: `BAK-C-${tag}`, name: `Cake Client ${tag}`, phone: `+9477${Math.floor(1000000 + Math.random() * 8999999)}` },
    });
    const cake = await bakeryService.createCustomCakeOrder({
      db,
      actorUserId: ctx.user.id,
      input: {
        branchId: ctx.branch.id,
        customerId: customer.id,
        cakeDescription: '2kg Chocolate Ribbon Cake',
        sizeLabel: '2kg',
        flavour: 'Chocolate',
        collectionAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        isDelivery: false,
        totalMinor: 12_500_00,
        advanceDepositMinor: 5_000_00,
      },
    });
    await expect(
      bakeryService.updateCustomCakeOrder({
        db,
        orderId: cake.id,
        actorUserId: ctx.user.id,
        input: { additionalPaymentMinor: 8_000_00 },
      }),
    ).rejects.toThrow(/exceeds remaining/i);
  });

  it('Product 09 (Café): manages table-free counter queue & blocks checkout for sold-out menu items', async () => {
    const ctx = await loadContext();
    const tag = Date.now().toString(36).toUpperCase();

    const latte = await db.product.create({
      data: {
        name: `Iced Kandy Latte ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'NON_STOCK',
        variants: {
          create: {
            sku: `CAF-LAT-${tag}`,
            name: `Iced Kandy Latte Large`,
            costMinor: 250_00n,
            sellingPriceMinor: 850_00n,
          },
        },
      },
      include: { variants: true },
    });
    const latteVar = latte.variants[0]!;

    // Queue order without table assignment
    const q = await cafeService.createQueueOrder({
      db,
      actorUserId: ctx.user.id,
      input: {
        branchId: ctx.branch.id,
        orderType: 'TAKEAWAY',
        station: 'BAR',
        customerLabel: 'Amaya',
        modifiersSummary: 'Large | Less Ice | 50% Sugar',
        isPreOrder: false,
      },
    });
    expect(q.tokenNumber).toMatch(/^C-\d{3}$/);

    await cafeService.updateQueueStatus({
      db,
      queueId: q.id,
      actorUserId: ctx.user.id,
      input: { status: 'READY' },
    });
    await cafeService.updateQueueStatus({
      db,
      queueId: q.id,
      actorUserId: ctx.user.id,
      input: { status: 'COLLECTED' },
    });

    // Sold-out toggle blocks POS checkout immediately
    await cafeService.toggleVariantSoldOut({
      db,
      variantId: latteVar.id,
      actorUserId: ctx.user.id,
      input: { isSoldOut: true },
    });

    await expect(
      salesService.checkout({
        db,
        tenant: ctx.tenant,
        user: ctx.user,
        input: {
          idempotencyKey: `caf-soldout-${tag}`,
          branchId: ctx.branch.id,
          warehouseId: ctx.warehouse.id,
          terminalId: ctx.terminal.id,
          registerShiftId: ctx.shift.id,
          applyPromotions: false,
          holdOnly: false,
          invoiceDiscount: { type: 'NONE' },
          serviceChargeBps: 0,
          cashRoundingUnitMinor: 0,
          lines: [{ variantId: latteVar.id, quantityDecimal: '1', discount: { type: 'NONE' } }],
          payments: [{ method: 'CASH', amountMinor: 850_00 }],
        },
      }),
    ).rejects.toThrow(/SOLD OUT/i);

    const analytics = await cafeService.getCafeAnalytics(db, ctx.branch.id);
    expect(analytics.ordersQueued30d).toBeGreaterThanOrEqual(1);
  });

  it('Product 10 (Salon): prevents concurrent chair double-booking & avoids deducting retail stock for pure services', async () => {
    const ctx = await loadContext();
    const tag = Date.now().toString(36).toUpperCase();

    const client = await db.customer.create({
      data: { code: `SLN-C-${tag}`, name: `Salon Client ${tag}`, phone: `+9471${Math.floor(1000000 + Math.random() * 8999999)}` },
    });

    const haircutProd = await db.product.create({
      data: {
        name: `Precision Haircut ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'SERVICE',
        variants: {
          create: {
            sku: `SLN-CUT-${tag}`,
            name: `Precision Haircut`,
            costMinor: 0n,
            sellingPriceMinor: 3_000_00n,
          },
        },
      },
      include: { variants: true },
    });
    const haircutVar = haircutProd.variants[0]!;

    await salonService.upsertSalonService({
      db,
      actorUserId: ctx.user.id,
      input: {
        variantId: haircutVar.id,
        durationMinutes: 45,
        defaultCommissionBps: 1500,
        staffPricingMinor: { [ctx.user.id]: 3_500_00 },
      },
    });

    const chair = await salonService.createResource(db, {
      branchId: ctx.branch.id,
      code: `CHAIR-${tag}`,
      name: `Styling Chair ${tag}`,
      resourceType: 'CHAIR',
    });

    const slotStart = new Date(Date.now() + 72 * 3600_000);
    const slotEnd = new Date(slotStart.getTime() + 45 * 60_000);

    // Concurrent booking race on identical chair & overlapping slot
    const [b1, b2] = await Promise.allSettled([
      salonService.bookAppointment({
        db,
        actorUserId: ctx.user.id,
        input: {
          branchId: ctx.branch.id,
          customerId: client.id,
          resourceId: chair.id,
          staffUserIds: [ctx.user.id],
          serviceVariantIds: [haircutVar.id],
          startsAt: slotStart.toISOString(),
          endsAt: slotEnd.toISOString(),
          isWalkIn: false,
          depositMinor: 1_000_00,
        },
      }),
      salonService.bookAppointment({
        db,
        actorUserId: ctx.user.id,
        input: {
          branchId: ctx.branch.id,
          customerId: client.id,
          resourceId: chair.id,
          staffUserIds: [ctx.user.id],
          serviceVariantIds: [haircutVar.id],
          startsAt: slotStart.toISOString(),
          endsAt: slotEnd.toISOString(),
          isWalkIn: false,
          depositMinor: 1_000_00,
        },
      }),
    ]);

    const ok = [b1, b2].filter((r) => r.status === 'fulfilled');
    const failed = [b1, b2].filter((r) => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);

    const appt = (ok[0] as PromiseFulfilledResult<{ id: string }>).value;

    // Complete appointment using staff-override pricing (LKR 3,500) + LKR 500 tip; deposit LKR 1,000 + LKR 3,000 cash
    const billed = await salonService.completeAppointmentAndBill({
      db,
      tenant: ctx.tenant,
      user: ctx.user,
      appointmentId: appt.id,
      input: {
        idempotencyKey: `sln-bill-${tag}`,
        warehouseId: ctx.warehouse.id,
        terminalId: ctx.terminal.id,
        registerShiftId: ctx.shift.id,
        tipMinor: 500_00,
        retailLines: [],
        payments: [{ method: 'CASH', amountMinor: 3_000_00 }],
      },
    });
    expect(billed.data.commissionMinor).toBe(525_00); // 15% of 3,500

    // Service-only transaction MUST NOT create any retail stock deduction
    const serviceBal = await db.inventoryBalance.findUnique({
      where: { warehouseId_variantId: { warehouseId: ctx.warehouse.id, variantId: haircutVar.id } },
    });
    expect(serviceBal).toBeNull();

    // Package redemption & exhaustion
    const pkg = await salonService.createPackage(db, {
      code: `PKG-${tag}`,
      name: `2-Session Facial Pack`,
      customerId: client.id,
      totalSessions: 2,
      priceMinor: 9_000_00,
    });
    await salonService.redeemPackageSession(db, pkg.id);
    const second = await salonService.redeemPackageSession(db, pkg.id);
    expect(second.status).toBe('EXHAUSTED');
    await expect(salonService.redeemPackageSession(db, pkg.id)).rejects.toThrow(/no remaining sessions/i);
  });

  it('Products 11 (Pharmacy) & 15 (Clinic Dev Sandbox): enforces boundary isolation, FEFO expired/recalled block, zero drug substitution, privacy-safe queue & signed encounter immutability', async () => {
    const ctx = await loadContext();
    const tag = Date.now().toString(36).toUpperCase();

    // 1. Commercial retail PRODUCTION tenant MUST be blocked from healthcare endpoints
    const commercialProdTenant: TenantContext = { ...ctx.tenant, environment: 'PRODUCTION', isDemo: false };
    await expect(
      healthcareService.listMedicines(db, commercialProdTenant),
    ).rejects.toThrow(/cannot run inside commercial retail PRODUCTION/i);

    // 2. Register prescription-only medicine + unrelated alternative medicine
    const amox = await db.product.create({
      data: {
        name: `Amoxicillin 500mg ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        trackBatches: true,
        trackExpiry: true,
        variants: {
          create: {
            sku: `PHR-AMX-${tag}`,
            name: `Amoxicillin 500mg Capsule`,
            costMinor: 15_00n,
            sellingPriceMinor: 25_00n,
          },
        },
      },
      include: { variants: true },
    });
    const amoxVar = amox.variants[0]!;

    const otherMed = await db.product.create({
      data: {
        name: `Paracetamol 500mg ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `PHR-PCM-${tag}`,
            name: `Paracetamol 500mg Tablet`,
            costMinor: 5_00n,
            sellingPriceMinor: 10_00n,
          },
        },
      },
      include: { variants: true },
    });

    await healthcareService.upsertMedicineSpec({
      db,
      tenant: ctx.tenant,
      actorUserId: ctx.user.id,
      input: {
        productId: amox.id,
        genericName: 'Amoxicillin',
        brandName: `CeylonAmox ${tag}`,
        strength: '500mg',
        dosageForm: 'Capsule',
        manufacturer: 'SPC Sri Lanka',
        nmraRegistrationRef: `NMRA-${tag}`,
        scheduleClass: 'SCHEDULE_IIB',
        packSize: 10,
        stripsPerBox: 10,
        maxRetailPriceMinor: 25_00,
        requiresPrescription: true,
      },
    });

    // Seed 3 batches: EXPIRED, RECALLED, and VALID FEFO
    await db.$transaction((tx) =>
      inventoryService.applyStockDeltaTx({
        tx,
        warehouseId: ctx.warehouse.id,
        variantId: amoxVar.id,
        quantityDeltaDecimal: '60',
        movementType: 'OPENING',
        unitCostMinor: 15_00,
        allowNegativeStock: false,
        actorUserId: ctx.user.id,
      }),
    );

    const expiredBatchNum = `EXP-${tag}`;
    const recalledBatchNum = `RCL-${tag}`;
    const validBatchNum = `FEFO-${tag}`;

    await db.inventoryBatch.createMany({
      data: [
        {
          warehouseId: ctx.warehouse.id,
          variantId: amoxVar.id,
          batchNumber: expiredBatchNum,
          expiryDate: new Date(Date.now() - 10 * 86_400_000),
          quantityOnHand: '20',
          unitCostMinor: 15_00n,
        },
        {
          warehouseId: ctx.warehouse.id,
          variantId: amoxVar.id,
          batchNumber: recalledBatchNum,
          expiryDate: new Date(Date.now() + 60 * 86_400_000),
          quantityOnHand: '20',
          unitCostMinor: 15_00n,
          isRecalled: true,
        },
        {
          warehouseId: ctx.warehouse.id,
          variantId: amoxVar.id,
          batchNumber: validBatchNum,
          expiryDate: new Date(Date.now() + 180 * 86_400_000),
          quantityOnHand: '20',
          unitCostMinor: 15_00n,
        },
      ],
    });

    // Dispensing Rx-only medicine without prescription MUST be blocked
    await expect(
      healthcareService.dispenseMedicine({
        db,
        tenant: ctx.tenant,
        user: ctx.user,
        input: {
          idempotencyKey: `phr-norx-${tag}`,
          warehouseId: ctx.warehouse.id,
          variantId: amoxVar.id,
          quantityDecimal: '10',
          dosageLabelText: '1 capsule 3 times daily after meals',
        },
      }),
    ).rejects.toThrow(/requires an approved clinician prescription/i);

    // 3. Clinic Fictional Patient Registration + Privacy-Safe Queue Display
    const fictionalName = `Fictional Test Patient ${tag}`;
    const patient = await healthcareService.registerPatient({
      db,
      tenant: ctx.tenant,
      actorUserId: ctx.user.id,
      input: {
        fullName: fictionalName,
        gender: 'MALE',
        phone: `+9477${Math.floor(1000000 + Math.random() * 8999999)}`,
        allergies: 'None known (fictional)',
        pdpaConsentRecorded: true,
        confirmFictionalDevRecord: true,
      },
    });
    expect(patient.isFictionalDevRecord).toBe(true);

    const appt = await healthcareService.createClinicAppointment({
      db,
      tenant: ctx.tenant,
      actorUserId: ctx.user.id,
      input: {
        branchId: ctx.branch.id,
        patientId: patient.id,
        doctorUserId: ctx.user.id,
        scheduledAt: new Date().toISOString(),
        isWalkIn: true,
      },
    });

    const queueDisplay = await healthcareService.getPrivacySafeQueueDisplay(
      db,
      ctx.tenant,
      ctx.branch.id,
    );
    const serializedQueue = JSON.stringify(queueDisplay);
    expect(serializedQueue).toContain(appt.tokenNumber);
    expect(serializedQueue).not.toContain(fictionalName); // ZERO PHI on public queue!

    // 4. Doctor Clinical Encounter -> Signed Immutable -> Audited Amendment
    const encounter = await healthcareService.createClinicalEncounter({
      db,
      tenant: ctx.tenant,
      doctorUserId: ctx.user.id,
      input: {
        patientId: patient.id,
        appointmentId: appt.id,
        chiefComplaint: 'Fictional dev test sore throat',
        vitalsJson: { tempC: 37.8, bp: '120/80' },
        clinicalNotes: 'Fictional clinician assessment only',
        doctorDiagnosis: 'Fictional acute pharyngitis (dev test)',
        signImmediately: true,
      },
    });
    await expect(
      healthcareService.signEncounter({
        db,
        tenant: ctx.tenant,
        encounterId: encounter.id,
        doctorUserId: ctx.user.id,
      }),
    ).rejects.toThrow(/immutable/i);

    const amendment = await healthcareService.amendSignedEncounter({
      db,
      tenant: ctx.tenant,
      encounterId: encounter.id,
      doctorUserId: ctx.user.id,
      input: {
        reason: 'Add follow-up hydration note',
        amendmentNote: 'Reviewed after 48 hours (fictional dev record)',
      },
    });
    expect(amendment.encounterId).toBe(encounter.id);

    // Verify PHI-free AuditEvent metadata
    const auditLogs = await db.auditEvent.findMany({
      where: { entityId: { in: [patient.id, encounter.id] } },
    });
    expect(JSON.stringify(auditLogs)).not.toContain(fictionalName);
    expect(JSON.stringify(auditLogs)).not.toContain('Fictional clinician assessment');

    // 5. Doctor-Authored Prescription -> Zero Unsupervised Substitution -> Partial FEFO Dispensing -> Traceability
    const rx = await healthcareService.createPrescription({
      db,
      tenant: ctx.tenant,
      doctorUserId: ctx.user.id,
      input: {
        patientId: patient.id,
        prescriberName: 'Dr. Fictional Clinician (Dev)',
        prescriberSlmcRef: 'SLMC-DEV-0001',
        encounterId: encounter.id,
        approveImmediately: true,
        items: [
          {
            variantId: amoxVar.id,
            doseInstructions: '1 capsule every 8 hours after food',
            frequency: 'TDS',
            durationDays: 5,
            route: 'Oral',
            prescribedQtyDecimal: '15',
          },
        ],
      },
    });

    // Unsupervised drug substitution MUST be strictly rejected
    await expect(
      healthcareService.dispenseMedicine({
        db,
        tenant: ctx.tenant,
        user: ctx.user,
        input: {
          idempotencyKey: `phr-sub-${tag}`,
          warehouseId: ctx.warehouse.id,
          prescriptionId: rx.id,
          variantId: otherMed.variants[0]!.id,
          quantityDecimal: '5',
          dosageLabelText: 'Substituted medicine test',
        },
      }),
    ).rejects.toThrow(/Unsupervised drug substitution is strictly prohibited/i);

    // Partial dispense 10 of 15 -> MUST pick VALID FEFO batch (skipping EXPIRED & RECALLED!)
    const disp1 = await healthcareService.dispenseMedicine({
      db,
      tenant: ctx.tenant,
      user: ctx.user,
      input: {
        idempotencyKey: `phr-disp1-${tag}`,
        warehouseId: ctx.warehouse.id,
        prescriptionId: rx.id,
        prescriptionItemId: rx.items[0]!.id,
        variantId: amoxVar.id,
        quantityDecimal: '10',
        pharmacistRegRef: 'NMRA-PHARM-DEV-01',
        dosageLabelText: 'Take 1 capsule every 8 hours after food',
      },
    });
    expect(disp1.data).toHaveLength(1);
    expect(disp1.data[0]!.batchNumberSnapshot).toBe(validBatchNum);

    const rxPartial = await db.prescription.findUniqueOrThrow({ where: { id: rx.id } });
    expect(rxPartial.status).toBe('PARTIALLY_DISPENSED');

    // Medication label HTML includes DEV/DEMO banner and batch traceability
    const label = await healthcareService.renderMedicationLabelHtml(db, ctx.tenant, disp1.data[0]!.id);
    expect(label.html).toContain('DEV/DEMO FICTIONAL SANDBOX');
    expect(label.html).toContain(validBatchNum);

    // Over-dispensing 6 when only 5 remain MUST be blocked
    await expect(
      healthcareService.dispenseMedicine({
        db,
        tenant: ctx.tenant,
        user: ctx.user,
        input: {
          idempotencyKey: `phr-over-${tag}`,
          warehouseId: ctx.warehouse.id,
          prescriptionId: rx.id,
          prescriptionItemId: rx.items[0]!.id,
          variantId: amoxVar.id,
          quantityDecimal: '6',
          dosageLabelText: 'Over dispense check',
        },
      }),
    ).rejects.toThrow(/exceeds remaining prescribed quantity/i);

    // Final dispense 5 -> Rx becomes FULLY_DISPENSED and batch trace locates both records
    await healthcareService.dispenseMedicine({
      db,
      tenant: ctx.tenant,
      user: ctx.user,
      input: {
        idempotencyKey: `phr-disp2-${tag}`,
        warehouseId: ctx.warehouse.id,
        prescriptionId: rx.id,
        prescriptionItemId: rx.items[0]!.id,
        variantId: amoxVar.id,
        quantityDecimal: '5',
        dosageLabelText: 'Take 1 capsule every 8 hours after food',
      },
    });
    const rxDone = await db.prescription.findUniqueOrThrow({ where: { id: rx.id } });
    expect(rxDone.status).toBe('FULLY_DISPENSED');

    const trace = await healthcareService.traceBatchRecall(db, ctx.tenant, validBatchNum);
    expect(trace.dispensingRecords).toHaveLength(2);
  });
});
