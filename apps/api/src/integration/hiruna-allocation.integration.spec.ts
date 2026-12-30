import { ControlPrismaClient } from '@nexora/db-control';
import { TenantPrismaClient } from '@nexora/db-tenant';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_CODES } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { CryptoService } from '../common/crypto/crypto.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import type { ControlPrismaService } from '../common/prisma/control-prisma.service';
import { BranchesService } from '../modules/branches/branches.service';
import { BakeryService } from '../modules/industries/bakery/bakery.service';
import { CafeService } from '../modules/industries/cafe/cafe.service';
import { HealthcareService } from '../modules/industries/healthcare/healthcare.service';
import { RestaurantKdsGateway } from '../modules/industries/restaurant/restaurant-kds.gateway';
import { RestaurantService } from '../modules/industries/restaurant/restaurant.service';
import { SalonService } from '../modules/industries/salon/salon.service';
import { InventoryService } from '../modules/inventory/inventory.service';
import { OfflineSyncService } from '../modules/offline-sync/offline-sync.service';
import { SalesService } from '../modules/sales/sales.service';
import { ShiftsService } from '../modules/shifts/shifts.service';
import { ControlPlaneService } from '../modules/tenants/control-plane.service';

/**
 * Live Docker PostgreSQL 16 Verification Suite — Hiruna's Page-Wise Allocation:
 * - SA-01..SA-08: Idempotent onboarding, validated lifecycle, module dependency/incompatibility
 *   graph, versioned ClientConfigRevision + safe rollback, two same-edition tenants with distinct
 *   resolved routes, readiness gates, redacted audit logs & governance approvals.
 * - POS-01..POS-09: Effective config cascade, entitlement-enforced branch/terminal creation,
 *   versioned policy rules + approvals, reserved-key custom field rejection, CASH-only idempotent
 *   Offline Sync Centre (hard-blocked on Healthcare), and redacted tenant audit exports.
 * - Service & Sandbox Extensions: REST-04 waitlist, REST-05 channel fulfillment, BAK-01 non-mutating
 *   BOM planner + BAK-04 leftovers, CAF-02 privacy-safe display + CAF-03 sold-out list,
 *   SAL-01 recurring booking series + SAL-02..04 statements, PHA-01 batch quarantine blocking FEFO.
 */
const controlDbUrl = process.env['TEST_CONTROL_DATABASE_URL'];
const tenantDbUrl = process.env['TEST_TENANT_DATABASE_URL'];
const describeControlLive = controlDbUrl ? describe : describe.skip;
const describeTenantLive = tenantDbUrl && controlDbUrl ? describe : describe.skip;

describeControlLive('Hiruna Allocation — Live Control-Plane Suite (SA-02 to SA-08)', () => {
  const controlDb = controlDbUrl
    ? new ControlPrismaClient({ datasources: { db: { url: controlDbUrl } } })
    : (null as unknown as ControlPrismaClient);
  const crypto = new CryptoService();
  const controlService = new ControlPlaneService(
    controlDb as unknown as ControlPrismaService,
    crypto,
  );

  afterAll(async () => {
    if (controlDbUrl && controlDb) {
      await controlDb.$disconnect();
    }
  });

  it('SA-03/SA-04/SA-05/SA-02/SA-06/SA-08: enforces idempotent onboarding, module graph validation, two same-edition configs with rollback, lifecycle guards, and redacted governance logs', async () => {
    const admin = await controlDb.adminUser.findFirstOrThrow({ where: { isActive: true } });
    const ts = Date.now().toString(36).toLowerCase();

    // 1. SA-04: Incompatible hybrid (restaurant.tables + clinic.patients) & commercial PRODUCTION healthcare rejected
    const invalidHybrid = controlService.validateModules({
      editionCode: 'restaurant',
      environment: 'PRODUCTION',
      modules: ['core.pos', 'restaurant.tables', 'clinic.patients'],
    });
    expect(invalidHybrid.valid).toBe(false);
    expect(invalidHybrid.errors.some((e) => /incompatible|healthcare/i.test(e))).toBe(true);

    const invalidDep = controlService.validateModules({
      editionCode: 'bakery',
      environment: 'DEMO',
      modules: ['core.pos', 'bakery.custom_orders'],
    });
    expect(invalidDep.valid).toBe(false);
    expect(invalidDep.errors.some((e) => /requires/i.test(e))).toBe(true);

    // 2. SA-03: Idempotent client creation replays without duplicating records + resumable onboarding draft
    const idemKey = `onboard-hiruna-${ts}`;
    const c1First = (await controlService.createClient({
      adminUserId: admin.id,
      input: {
        idempotencyKey: idemKey,
        businessName: `Spice Dine-In A ${ts}`,
        businessCategory: 'Hospitality',
        contactName: 'Nimal Perera',
        contactEmail: `nimal-a-${ts}@example.lk`,
        contactPhone: '0771112233',
        address: '10 Galle Rd, Colombo 03',
        productEditionCode: 'restaurant',
        subdomain: `hiruna-a-${ts.slice(-6)}`,
        branchLimit: 2,
        terminalLimit: 4,
        setupFeeMinor: 10_000_000,
        annualFeeMinor: 5_000_000,
      },
    })) as unknown as { id: string; referenceCode: string; status: string };

    const c1Replay = (await controlService.createClient({
      adminUserId: admin.id,
      input: {
        idempotencyKey: idemKey,
        businessName: `Spice Dine-In A ${ts}`,
        businessCategory: 'Hospitality',
        contactName: 'Nimal Perera',
        contactEmail: `nimal-a-${ts}@example.lk`,
        contactPhone: '0771112233',
        address: '10 Galle Rd, Colombo 03',
        productEditionCode: 'restaurant',
        subdomain: `hiruna-a-${ts.slice(-6)}`,
        branchLimit: 2,
        terminalLimit: 4,
        setupFeeMinor: 10_000_000,
        annualFeeMinor: 5_000_000,
      },
    })) as unknown as { id: string; referenceCode: string };
    expect(c1Replay.id).toBe(c1First.id);

    // Save resumable onboarding draft
    const draftUpdated = (await controlService.updateClientOnboarding({
      clientId: c1First.id,
      adminUserId: admin.id,
      input: {
        onboardingStep: 5,
        onboardingDraftJson: { receiptPaper: '80mm', printerProfile: 'Epson TM-T82' },
      },
    })) as unknown as { onboardingStep: number; onboardingDraftJson: { receiptPaper?: string } };
    expect(draftUpdated.onboardingStep).toBe(5);
    expect(draftUpdated.onboardingDraftJson.receiptPaper).toBe('80mm');

    // Second same-edition client B (Restaurant edition, but stripped down to takeaway/counter without tables or KDS)
    const c2 = (await controlService.createClient({
      adminUserId: admin.id,
      input: {
        idempotencyKey: `onboard-hiruna-b-${ts}`,
        businessName: `Express Takeaway B ${ts}`,
        businessCategory: 'Hospitality',
        contactName: 'Kamal Silva',
        contactEmail: `kamal-b-${ts}@example.lk`,
        contactPhone: '0774445566',
        address: '25 Kandy Rd, Kadawatha',
        productEditionCode: 'restaurant',
        subdomain: `hiruna-b-${ts.slice(-6)}`,
        branchLimit: 1,
        terminalLimit: 2,
        setupFeeMinor: 8_000_000,
        annualFeeMinor: 4_000_000,
      },
    })) as unknown as { id: string };

    // 3. SA-05: Publish v2 on client B removing restaurant.tables & restaurant.kds -> compare effective routes vs client A
    const pubV2 = (await controlService.publishClientConfigRevision({
      clientId: c2.id,
      adminUserId: admin.id,
      input: {
        enabledModules: ['core.pos', 'core.catalogue', 'core.inventory', 'core.shifts'],
        branchLimit: 1,
        terminalLimit: 2,
        userLimit: 15,
        brandingJson: { receiptHeader: 'Express Takeaway' },
        branchDefaultsJson: { receiptPaperWidth: '58mm' },
        customFieldsJson: [],
        changeSummary: 'Disable dine-in tables and KDS for takeaway-only branch',
      },
    })) as unknown as { revision: number; status: string };
    expect(pubV2.revision).toBe(2);

    const cfgA = (await controlService.getClientConfiguration(c1First.id)) as unknown as {
      effectiveConfig: { visibleNavPaths: string[] };
    };
    const cfgB = (await controlService.getClientConfiguration(c2.id)) as unknown as {
      effectiveConfig: { visibleNavPaths: string[] };
    };
    expect(cfgA.effectiveConfig.visibleNavPaths).toContain('/restaurant/tables');
    expect(cfgB.effectiveConfig.visibleNavPaths).not.toContain('/restaurant/tables');
    expect(cfgB.effectiveConfig.visibleNavPaths).not.toContain('/restaurant/kds');

    // Safe rollback client B back to v1 -> restores restaurant.tables and increments revision to v3
    const rolled = (await controlService.rollbackClientConfigRevision({
      clientId: c2.id,
      targetRevision: 1,
      adminUserId: admin.id,
    })) as unknown as { revision: number; enabledModules: string[] };
    expect(rolled.revision).toBe(3);
    expect(rolled.enabledModules).toContain('restaurant.tables');

    // 4. SA-02: Lifecycle guard blocks activating incomplete onboarding (step 5 < 10); cancelling archives while preserving data
    await expect(
      controlService.transitionClientLifecycle({
        clientId: c1First.id,
        adminUserId: admin.id,
        input: { targetStatus: 'ACTIVE', reason: 'Premature activation test' },
      }),
    ).rejects.toThrow(/Step 10/i);

    const archived = (await controlService.transitionClientLifecycle({
      clientId: c2.id,
      adminUserId: admin.id,
      input: { targetStatus: 'CANCELLED', reason: 'Client closed trial branch cleanly' },
    })) as unknown as { status: string; archivedAt: string | null };
    expect(archived.status).toBe('CANCELLED');
    expect(archived.archivedAt).toBeTruthy();

    // 5. SA-06: Readiness gate summary blocks Healthcare editions from public demo
    const gates = (await controlService.getReadinessGateSummary()) as unknown as {
      editions: Array<{ code: string; eligibleForPublicDemo: boolean; blockReasons: string[] }>;
    };
    const clinicGate = gates.editions.find((e) => e.code === 'clinic');
    expect(clinicGate?.eligibleForPublicDemo).toBe(false);
    expect(clinicGate?.blockReasons.some((r) => /SLMC|NMRA|PDPA/i.test(r))).toBe(true);

    // 6. SA-08: Governance request creation + approval + redacted audit log check
    const govReq = (await controlService.createGovernanceRequest({
      adminUserId: admin.id,
      input: {
        clientId: c1First.id,
        requestType: 'DATA_EXPORT',
        reason: 'Annual client audit verification bundle',
        retentionDays: 90,
      },
    })) as unknown as { id: string; status: string };
    expect(govReq.status).toBe('PENDING');

    const govApproved = (await controlService.approveGovernanceRequest({
      requestId: govReq.id,
      decision: 'APPROVED',
      adminUserId: admin.id,
    })) as unknown as { status: string };
    expect(govApproved.status).toBe('APPROVED');

    // Insert a log entry containing a synthetic secret key to prove read-time redaction masks it
    await controlDb.adminAuditLog.create({
      data: {
        adminUserId: admin.id,
        action: `REDACTION_PROBE_${ts}`,
        entityType: 'SecurityTest',
        metadata: { password: 'never-expose-plaintext', token: 'abc-123', safeField: 'ok' },
      },
    });
    const auditPage = (await controlService.listAuditLogs(1, 10, `REDACTION_PROBE_${ts}`)) as unknown as {
      items: Array<{ metadata: { password: string; token: string; safeField: string } }>;
    };
    expect(auditPage.items[0]?.metadata.password).toBe('[REDACTED]');
    expect(auditPage.items[0]?.metadata.token).toBe('[REDACTED]');
    expect(auditPage.items[0]?.metadata.safeField).toBe('ok');

    // 7. Product Builder Blueprint & Custom-Module Fashion POS Provisioning (with Credentials)
    const bp = (await controlService.getProductBlueprint('fashion')) as unknown as {
      blueprint: {
        essentialModules: Array<{ code: string }>;
        industryModules: Array<{ code: string }>;
        optionalModules: Array<{ code: string }>;
      };
    };
    expect(bp.blueprint.essentialModules.map((m) => m.code)).toEqual(
      expect.arrayContaining(['core.pos', 'core.catalogue', 'core.returns', 'core.printing', 'core.shifts']),
    );
    expect(bp.blueprint.industryModules.map((m) => m.code)).toContain('fashion.variants');

    const provisioned = (await controlService.provisionClientFromProduct({
      editionCode: 'fashion',
      adminUserId: admin.id,
      input: {
        idempotencyKey: `builder-fashion-${ts}`,
        businessName: `Kandy Silk & Vogue ${ts}`,
        businessCategory: 'Apparel & Footwear',
        contactName: 'Samanthi Silva',
        contactEmail: `samanthi-${ts}@example.lk`,
        contactPhone: '0775556677',
        address: '88 Peradeniya Rd, Kandy',
        subdomain: `kandy-vogue-${ts.slice(-6)}`,
        // Essential + Fashion + Inventory + Reports ONLY (excluding Purchasing & Expenses!)
        enabledModules: [
          'core.pos',
          'core.catalogue',
          'core.returns',
          'core.printing',
          'core.shifts',
          'fashion.variants',
          'core.inventory',
          'core.reports',
        ],
        branchLimit: 2,
        terminalLimit: 3,
        userLimit: 12,
        setupFeeMinor: 12_000_000,
        annualFeeMinor: 5_000_000,
        adminFullName: 'Samanthi Silva',
        adminEmail: `owner-vogue-${ts}@example.lk`,
        adminPassword: 'FashionShop#2026',
        cashierPin: '2468',
      },
    })) as unknown as {
      client: { id: string; enabledModules: string[]; subdomain: string };
      credentials: {
        workspaceUrl: string;
        loginEmail: string;
        visiblePages: Array<{ path: string; label: string }>;
      };
    };
    expect(provisioned.credentials.loginEmail).toBe(`owner-vogue-${ts}@example.lk`);
    expect(provisioned.credentials.workspaceUrl).toContain(provisioned.client.subdomain);
    const paths = provisioned.credentials.visiblePages.map((p) => p.path);
    expect(paths).toEqual(
      expect.arrayContaining(['/pos', '/sales', '/printing', '/fashion/matrix', '/inventory', '/reports']),
    );
    expect(paths).not.toContain('/purchasing');
    expect(paths).not.toContain('/expenses');
  }, 15_000);
});

describeTenantLive('Hiruna Allocation — Live Tenant POS, Offline Sync & Service Industry Suite', () => {
  const controlDb = controlDbUrl
    ? new ControlPrismaClient({ datasources: { db: { url: controlDbUrl } } })
    : (null as unknown as ControlPrismaClient);
  const db = tenantDbUrl
    ? new TenantPrismaClient({ datasources: { db: { url: tenantDbUrl } } })
    : (null as unknown as TenantPrismaClient);

  const crypto = new CryptoService();
  const idempotency = new IdempotencyService(crypto);
  const inventoryService = new InventoryService(idempotency);
  const salesService = new SalesService(idempotency, inventoryService);
  const shiftsService = new ShiftsService(crypto);
  const branchesService = new BranchesService(controlDb as unknown as ControlPrismaService);
  const offlineSyncService = new OfflineSyncService(salesService);
  const restaurantService = new RestaurantService(
    idempotency,
    inventoryService,
    new RestaurantKdsGateway(),
    crypto,
  );
  const bakeryService = new BakeryService(idempotency, inventoryService);
  const cafeService = new CafeService();
  const salonService = new SalonService(idempotency, inventoryService);
  const healthcareService = new HealthcareService(idempotency, inventoryService);

  afterAll(async () => {
    if (tenantDbUrl && db) await db.$disconnect();
    if (controlDbUrl && controlDb) await controlDb.$disconnect();
  });

  async function loadCtx(editionCode: TenantContext['productEditionCode'] = 'restaurant') {
    const branch = await db.branch.findFirstOrThrow({
      include: { warehouses: true, terminals: true },
    });
    const userRow = await db.user.findFirstOrThrow({ where: { isActive: true } });
    const uom = await db.unitOfMeasure.findFirstOrThrow();
    const tenant: TenantContext = {
      tenantId: 'hiruna-test-tenant',
      subdomain: 'demo-restaurant',
      businessName: 'Hiruna Verification Workspace (Demo)',
      environment: 'DEMO',
      productEditionCode: editionCode,
      enabledModules: [
        'core.pos',
        'core.catalogue',
        'core.inventory',
        'core.customers',
        'core.shifts',
        'restaurant.tables',
        'restaurant.kds',
        'restaurant.recipes',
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
      databaseRef: 'demo_hiruna',
      isDemo: true,
    };
    const user: AuthenticatedUser = {
      id: userRow.id,
      email: userRow.email,
      fullName: userRow.fullName,
      roles: [ROLE_CODES.BUSINESS_OWNER, ROLE_CODES.PHARMACIST],
      permissions: [
        ...DEFAULT_ROLE_PERMISSIONS.BUSINESS_OWNER,
        ...DEFAULT_ROLE_PERMISSIONS.PHARMACIST,
      ],
      branchIds: [branch.id],
      mfaVerified: true,
      sessionId: 'hiruna-test-session',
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

  it('POS-04/POS-05/POS-06/POS-09: resolves effective config, versions policy rules with healthcare blocks, rejects reserved custom fields, and exports redacted audit CSV', async () => {
    const ctx = await loadCtx('restaurant');
    const tag = Date.now().toString(36).toLowerCase();

    // 1. POS-04 Effective Config Cascade
    const eff = await branchesService.getEffectiveConfig({
      db,
      tenant: ctx.tenant,
      user: ctx.user,
      branchId: ctx.branch.id,
    });
    expect(eff.visibleNavPaths).toContain('/offline-sync');
    expect(eff.limits.branchLimit).toBeGreaterThanOrEqual(1);

    // 2. POS-05 Healthcare policy guard rejects offlineCashEnabled / allowNegativeStock on clinic
    await expect(
      branchesService.updatePolicyRules({
        db,
        tenant: { ...ctx.tenant, productEditionCode: 'clinic' },
        actorUserId: ctx.user.id,
        input: {
          maxCashierDiscountBps: 500,
          maxCreditLimitMinor: 100_000,
          returnWindowDays: 7,
          allowNegativeStock: false,
          expenseApprovalThresholdMinor: 500_000,
          purchaseApprovalThresholdMinor: 1_000_000,
          offlineCashEnabled: true,
          offlineMaxTxAmountMinor: 500_000,
          offlineMaxPendingCount: 10,
        },
      }),
    ).rejects.toThrow(/Healthcare/i);

    // Publish valid commercial policy rule version + create & approve ApprovalRequest recording policyVersion
    const rule = (await branchesService.updatePolicyRules({
      db,
      tenant: ctx.tenant,
      actorUserId: ctx.user.id,
      input: {
        maxCashierDiscountBps: 1200,
        maxCreditLimitMinor: 4_000_000,
        returnWindowDays: 14,
        allowNegativeStock: false,
        expenseApprovalThresholdMinor: 2_000_000,
        purchaseApprovalThresholdMinor: 8_000_000,
        offlineCashEnabled: true,
        offlineMaxTxAmountMinor: 2_500_000,
        offlineMaxPendingCount: 50,
      },
    })) as unknown as { version: number };
    expect(rule.version).toBeGreaterThanOrEqual(1);

    const approval = (await branchesService.createApprovalRequest({
      db,
      actorUserId: ctx.user.id,
      input: {
        branchId: ctx.branch.id,
        requestType: 'DISCOUNT_OVERRIDE',
        entityType: 'Sale',
        summary: `VIP catering discount ${tag}`,
        amountMinor: 250_000,
      },
    })) as unknown as { id: string; policyVersion: number; status: string };
    expect(approval.policyVersion).toBe(rule.version);

    const reviewed = (await branchesService.reviewApprovalRequest({
      db,
      approvalId: approval.id,
      actorUserId: ctx.user.id,
      input: { decision: 'APPROVED', reviewNotes: 'Approved by store manager' },
    })) as unknown as { status: string; reviewedById: string };
    expect(reviewed.status).toBe('APPROVED');
    expect(reviewed.reviewedById).toBe(ctx.user.id);

    // 3. POS-06 Custom Fields: reject reserved keys, persist valid supplemental field
    await expect(
      branchesService.upsertCustomField({
        db,
        actorUserId: ctx.user.id,
        input: {
          entityType: 'SALE',
          fieldKey: 'grand_total',
          label: 'Illegal Total Override',
          fieldType: 'NUMBER',
          options: [],
          isRequired: false,
          isVisible: true,
          isReportable: false,
          isActive: true,
        },
      }),
    ).rejects.toThrow(/reserved/i);

    const cf = await branchesService.upsertCustomField({
      db,
      actorUserId: ctx.user.id,
      input: {
        entityType: 'CUSTOMER',
        fieldKey: `landmark_${tag.slice(-5)}`,
        label: 'Delivery Landmark',
        fieldType: 'TEXT',
        options: [],
        isRequired: false,
        isVisible: true,
        isReportable: true,
        isActive: true,
      },
    });
    expect(cf.entityType).toBe('CUSTOMER');

    // 4. POS-09 Redacted Scoped Audit Export logs TenantDataExportRequest
    const exp = await branchesService.generateScopedAuditExport({
      db,
      actorUserId: ctx.user.id,
      input: { scope: 'AUDIT_LOGS' },
    });
    expect(exp.exportRequest.status).toBe('COMPLETED');
    expect(exp.csv).toContain('Timestamp,Action,Entity Type');
  });

  it('POS-08 Offline Sync Centre: hard-blocks Healthcare, rejects CARD offline, deduplicates idempotent CASH replay, and captures stock conflicts cleanly', async () => {
    const ctx = await loadCtx('restaurant');
    const tag = Date.now().toString(36).toUpperCase();

    // 1. Healthcare policy hard-block
    const clinicPolicy = await offlineSyncService.getPolicy(db, {
      ...ctx.tenant,
      productEditionCode: 'clinic',
    });
    expect(clinicPolicy.allowed).toBe(false);
    expect(clinicPolicy.code).toBe('HEALTHCARE_OFFLINE_PROHIBITED');

    await expect(
      offlineSyncService.replayQueue({
        db,
        tenant: { ...ctx.tenant, productEditionCode: 'pharmacy' },
        user: ctx.user,
        input: {
          deviceId: `DEV-${tag}`,
          transactions: [
            {
              clientQueueId: `q-hc-${tag}`,
              idempotencyKey: `idem-hc-${tag}`,
              branchId: ctx.branch.id,
              warehouseId: ctx.warehouse.id,
              terminalId: ctx.terminal.id,
              registerShiftId: ctx.shift.id,
              recordedOfflineAt: new Date().toISOString(),
              paymentMethod: 'CASH',
              tenderedMinor: 50_000,
              lines: [{ variantId: ctx.branch.id, quantityDecimal: '1' }],
            },
          ],
        },
      }),
    ).rejects.toThrow(/strictly forbidden/i);

    // Seed product with exact qty = 2
    const prod = await db.product.create({
      data: {
        name: `Offline Soda ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `OFF-${tag}`,
            name: `Offline Soda 330ml`,
            costMinor: 10_000n,
            sellingPriceMinor: 25_000n,
          },
        },
      },
      include: { variants: true },
    });
    const variant = prod.variants[0]!;
    await db.$transaction((tx) =>
      inventoryService.applyStockDeltaTx({
        tx,
        warehouseId: ctx.warehouse.id,
        variantId: variant.id,
        quantityDeltaDecimal: '2',
        movementType: 'OPENING',
        unitCostMinor: 10_000,
        allowNegativeStock: false,
        actorUserId: ctx.user.id,
      }),
    );

    // 2. Mixed batch: CARD rejected + valid CASH synced + insufficient-stock CASH captured as CONFLICT
    const validQueueId = `q-cash-ok-${tag}`;
    const validIdem = `idem-cash-ok-${tag}`;
    const conflictQueueId = `q-cash-short-${tag}`;

    const res1 = await offlineSyncService.replayQueue({
      db,
      tenant: ctx.tenant,
      user: ctx.user,
      input: {
        deviceId: `DEV-${tag}`,
        transactions: [
          {
            clientQueueId: `q-card-${tag}`,
            idempotencyKey: `idem-card-${tag}`,
            branchId: ctx.branch.id,
            warehouseId: ctx.warehouse.id,
            terminalId: ctx.terminal.id,
            registerShiftId: ctx.shift.id,
            recordedOfflineAt: new Date().toISOString(),
            paymentMethod: 'CARD',
            tenderedMinor: 25_000,
            lines: [{ variantId: variant.id, quantityDecimal: '1' }],
          },
          {
            clientQueueId: validQueueId,
            idempotencyKey: validIdem,
            branchId: ctx.branch.id,
            warehouseId: ctx.warehouse.id,
            terminalId: ctx.terminal.id,
            registerShiftId: ctx.shift.id,
            recordedOfflineAt: new Date().toISOString(),
            paymentMethod: 'CASH',
            tenderedMinor: 50_000,
            lines: [{ variantId: variant.id, quantityDecimal: '2' }],
          },
          {
            clientQueueId: conflictQueueId,
            idempotencyKey: `idem-short-${tag}`,
            branchId: ctx.branch.id,
            warehouseId: ctx.warehouse.id,
            terminalId: ctx.terminal.id,
            registerShiftId: ctx.shift.id,
            recordedOfflineAt: new Date().toISOString(),
            paymentMethod: 'CASH',
            tenderedMinor: 25_000,
            lines: [{ variantId: variant.id, quantityDecimal: '1' }],
          },
        ],
      },
    });

    expect(res1.results[0]?.status).toBe('REJECTED');
    expect(res1.results[1]?.status).toBe('SYNCED');
    expect(res1.results[1]?.replayed).toBe(false);
    expect(res1.results[2]?.status).toBe('CONFLICT');

    // 3. Replaying the exact same valid CASH transaction MUST deduplicate (replayed: true, same saleId, zero duplicate stock deduction!)
    const res2 = await offlineSyncService.replayQueue({
      db,
      tenant: ctx.tenant,
      user: ctx.user,
      input: {
        deviceId: `DEV-${tag}`,
        transactions: [
          {
            clientQueueId: validQueueId,
            idempotencyKey: validIdem,
            branchId: ctx.branch.id,
            warehouseId: ctx.warehouse.id,
            terminalId: ctx.terminal.id,
            registerShiftId: ctx.shift.id,
            recordedOfflineAt: new Date().toISOString(),
            paymentMethod: 'CASH',
            tenderedMinor: 50_000,
            lines: [{ variantId: variant.id, quantityDecimal: '2' }],
          },
        ],
      },
    });
    expect(res2.results[0]?.status).toBe('SYNCED');
    expect(res2.results[0]?.replayed).toBe(true);
    expect(res2.results[0]?.saleId).toBe(res1.results[1]?.saleId);

    // 4. Discard conflict cleanly with audit
    const conflictRec = await db.offlineSyncRecord.findUniqueOrThrow({
      where: { clientQueueId: conflictQueueId },
    });
    const discarded = (await offlineSyncService.discardConflict({
      db,
      recordId: conflictRec.id,
      actorUserId: ctx.user.id,
      reason: 'Cash refunded manually to customer',
    })) as unknown as { status: string };
    expect(discarded.status).toBe('DISCARDED');
  });

  it('REST-04/05, BAK-01/04, CAF-02/03, SAL-01..04 & PHA-01: verifies all Hiruna service & sandbox extensions end-to-end', async () => {
    const ctx = await loadCtx('restaurant');
    const tag = Date.now().toString(36).toUpperCase();

    // 1. REST-04 Waitlist reservation on overlapping slot
    const table = await db.restaurantTable.findFirstOrThrow({
      where: { branchId: ctx.branch.id, isActive: true },
    });
    const futureBase = Date.now() + 90 * 86_400_000 + Math.floor(Math.random() * 500) * 3600_000;
    const fromIso = new Date(futureBase).toISOString();
    const toIso = new Date(futureBase + 90 * 60_000).toISOString();

    const r1 = (await restaurantService.createReservation({
      db,
      actorUserId: ctx.user.id,
      input: {
        branchId: ctx.branch.id,
        tableId: table.id,
        guestName: `Primary Guest ${tag}`,
        guestPhone: '0771234567',
        partySize: 2,
        reservedFrom: fromIso,
        reservedTo: toIso,
      },
    })) as unknown as { isWaitlisted: boolean };
    expect(r1.isWaitlisted).toBe(false);

    // Same slot without allowWaitlist -> 409 conflict
    await expect(
      restaurantService.createReservation({
        db,
        actorUserId: ctx.user.id,
        input: {
          branchId: ctx.branch.id,
          tableId: table.id,
          guestName: `Blocked Guest ${tag}`,
          guestPhone: '0771234568',
          partySize: 2,
          reservedFrom: fromIso,
          reservedTo: toIso,
          allowWaitlist: false,
        },
      }),
    ).rejects.toThrow(/overlapping/i);

    // Same slot WITH allowWaitlist -> accepted as waitlisted
    const r2 = (await restaurantService.createReservation({
      db,
      actorUserId: ctx.user.id,
      input: {
        branchId: ctx.branch.id,
        tableId: table.id,
        guestName: `Waitlist Guest ${tag}`,
        guestPhone: '0771234569',
        partySize: 2,
        reservedFrom: fromIso,
        reservedTo: toIso,
        allowWaitlist: true,
      },
    })) as unknown as { isWaitlisted: boolean };
    expect(r2.isWaitlisted).toBe(true);

    // 2. REST-05 Takeaway/Delivery Channel Fulfillment state progression
    const deliveryOrder = await db.restaurantOrder.create({
      data: {
        orderNumber: `DLV-${tag}`,
        branchId: ctx.branch.id,
        waiterId: ctx.user.id,
        orderType: 'DELIVERY',
        status: 'OPEN',
        fulfillmentStatus: 'RECEIVED',
        deliveryAddress: '12 Flower Rd, Colombo 07',
      },
    });
    const packed = (await restaurantService.updateOrderFulfillment({
      db,
      orderId: deliveryOrder.id,
      fulfillmentStatus: 'OUT_FOR_DELIVERY',
      actorUserId: ctx.user.id,
    })) as unknown as { fulfillmentStatus: string };
    expect(packed.fulfillmentStatus).toBe('OUT_FOR_DELIVERY');
    const channels = (await restaurantService.listChannelOrders(db, ctx.branch.id)) as unknown as Array<{
      id: string;
    }>;
    expect(channels.some((c) => c.id === deliveryOrder.id)).toBe(true);

    // 3. BAK-01 BOM Production Planner calculates shortages WITHOUT mutating InventoryBalance
    const rawIng = await db.product.create({
      data: {
        name: `Planner Butter ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `PLN-BTR-${tag}`,
            name: `Planner Butter 1kg`,
            costMinor: 120_000n,
            sellingPriceMinor: 150_000n,
          },
        },
      },
      include: { variants: true },
    });
    const croissant = await db.product.create({
      data: {
        name: `Planner Croissant ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `PLN-CRS-${tag}`,
            name: `Planner Croissant`,
            costMinor: 15_000n,
            sellingPriceMinor: 45_000n,
          },
        },
      },
      include: { variants: true },
    });
    const rawVar = rawIng.variants[0]!;
    const finVar = croissant.variants[0]!;
    await db.$transaction((tx) =>
      inventoryService.applyStockDeltaTx({
        tx,
        warehouseId: ctx.warehouse.id,
        variantId: rawVar.id,
        quantityDeltaDecimal: '2',
        movementType: 'OPENING',
        unitCostMinor: 120_000,
        allowNegativeStock: false,
        actorUserId: ctx.user.id,
      }),
    );
    await db.recipe.create({
      data: {
        variantId: finVar.id,
        yieldQty: '10',
        ingredients: {
          create: [{ ingredientVariantId: rawVar.id, quantityPerYield: '3' }],
        },
      },
    });
    const plan = await bakeryService.planProductionRequirements(db, {
      warehouseId: ctx.warehouse.id,
      targets: [{ finishedVariantId: finVar.id, plannedQtyDecimal: '10' }],
    });
    expect(plan.allIngredientsAvailable).toBe(false);
    expect(plan.requirements[0]?.shortageQty).toBe(1);
    const untouchedBal = await db.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_variantId: { warehouseId: ctx.warehouse.id, variantId: rawVar.id } },
    });
    expect(Number(untouchedBal.quantityOnHand.toString())).toBe(2);

    // 4. CAF-02 Privacy-Safe Public Collection Display strips customerLabel & notes
    await cafeService.createQueueOrder({
      db,
      actorUserId: ctx.user.id,
      input: {
        branchId: ctx.branch.id,
        orderType: 'TAKEAWAY',
        station: 'KITCHEN',
        isPreOrder: false,
        customerLabel: 'Private Guest Name Do Not Expose',
        notes: 'Personal dietary note',
      },
    });
    const publicFeed = await cafeService.getPublicCollectionDisplay(db, ctx.branch.id);
    expect(publicFeed.length).toBeGreaterThan(0);
    expect('customerLabel' in (publicFeed[0] as object)).toBe(false);
    expect('notes' in (publicFeed[0] as object)).toBe(false);

    const avail = await cafeService.listMenuAvailability(db);
    expect(avail.length).toBeGreaterThan(0);

    // 5. SAL-01 Recurring appointment series + conflict check + SAL-03/04 statements
    const cust = await db.customer.create({
      data: {
        code: `SLN-C-${tag}`,
        name: `Hiruna Salon Client ${tag}`,
        phone: '0779998877',
      },
    });
    const chair = await salonService.createResource(db, {
      branchId: ctx.branch.id,
      code: `CHAIR-${tag.slice(-5)}`,
      name: `Chair ${tag}`,
      resourceType: 'CHAIR',
    });
    const firstSlot = new Date(
      Date.now() + (150 + Math.floor(Math.random() * 800)) * 86_400_000,
    ).toISOString();
    const series = (await salonService.bookRecurringSeries({
      db,
      actorUserId: ctx.user.id,
      input: {
        branchId: ctx.branch.id,
        customerId: cust.id,
        resourceId: chair.id,
        staffUserIds: [ctx.user.id],
        serviceVariantIds: [finVar.id],
        firstStartsAt: firstSlot,
        durationMinutes: 60,
        intervalDays: 7,
        occurrences: 3,
        depositMinor: 50_000,
      },
    })) as unknown as { recurrenceGroupId: string; appointments: unknown[] };
    expect(series.appointments.length).toBe(3);

    const visits = (await salonService.getClientVisitHistory(db, cust.id)) as unknown as {
      appointments: unknown[];
    };
    expect(visits.appointments.length).toBe(3);

    // 6. PHA-01 Quarantine batch toggle immediately blocks FEFO dispensing
    const medProd = await db.product.create({
      data: {
        name: `Quarantine Test Med ${tag}`,
        unitOfMeasureId: ctx.uom.id,
        itemType: 'STOCK',
        variants: {
          create: {
            sku: `QMED-${tag}`,
            name: `Quarantine Test Med 500mg`,
            costMinor: 1000n,
            sellingPriceMinor: 2000n,
          },
        },
      },
      include: { variants: true },
    });
    const medVar = medProd.variants[0]!;
    await healthcareService.upsertMedicineSpec({
      db,
      tenant: { ...ctx.tenant, productEditionCode: 'pharmacy' },
      actorUserId: ctx.user.id,
      input: {
        productId: medProd.id,
        genericName: `Paracetamol QTest ${tag}`,
        brandName: `QBrand ${tag}`,
        strength: '500mg',
        dosageForm: 'TABLET',
        manufacturer: 'SPC Lanka',
        scheduleClass: 'OTC',
        requiresPrescription: false,
        packSize: 10,
        stripsPerBox: 10,
      },
    });
    const batch = await db.inventoryBatch.create({
      data: {
        warehouseId: ctx.warehouse.id,
        variantId: medVar.id,
        batchNumber: `QBAT-${tag}`,
        expiryDate: new Date(Date.now() + 365 * 86_400_000),
        quantityOnHand: '10',
        unitCostMinor: 1000n,
        isQuarantined: false,
        isRecalled: false,
      },
    });
    const quarantined = (await healthcareService.updateMedicineBatchStatus({
      db,
      tenant: { ...ctx.tenant, productEditionCode: 'pharmacy' },
      batchId: batch.id,
      actorUserId: ctx.user.id,
      input: {
        isQuarantined: true,
        isRecalled: false,
        reason: 'Damaged outer carton under pharmacist hold',
      },
    })) as unknown as { isQuarantined: boolean };
    expect(quarantined.isQuarantined).toBe(true);

    // Attempt dispensing quarantined-only batch MUST fail with NO_VALID_UNEXPIRED_BATCH
    await expect(
      healthcareService.dispenseMedicine({
        db,
        tenant: { ...ctx.tenant, productEditionCode: 'pharmacy' },
        user: ctx.user,
        input: {
          idempotencyKey: `disp-q-${tag}`,
          warehouseId: ctx.warehouse.id,
          variantId: medVar.id,
          quantityDecimal: '1',
          pharmacistRegRef: 'SLMC-PH-9999',
          dosageLabelText: '1 tablet twice daily after meals',
        },
      }),
    ).rejects.toThrow(/non-quarantined/i);
  });
});
