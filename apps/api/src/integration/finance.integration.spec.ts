import { TenantPrismaClient } from '@nexora/db-tenant';
import { DEFAULT_ROLE_PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { CryptoService } from '../common/crypto/crypto.service';
import { BranchScopeGuard } from '../common/guards/branch-scope.guard';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { ExpensesService } from '../modules/expenses/expenses.service';
import { InventoryService } from '../modules/inventory/inventory.service';
import { ageBalance, FinanceService } from '../modules/reports/finance.service';
import { ReportBuilderService } from '../modules/reports/report-builder.service';
import { DocumentsService } from '../modules/printing/documents.service';
import { ProductsService } from '../modules/products/products.service';
import { ReportsService } from '../modules/reports/reports.service';
import { ReturnsService } from '../modules/returns/returns.service';
import { SalesService } from '../modules/sales/sales.service';
import { ShiftsService } from '../modules/shifts/shifts.service';

describe('ageBalance', () => {
  it('ages the newest open charges and reports what it cannot explain', () => {
    const now = new Date('2027-06-30T00:00:00Z');
    const charges = [
      { date: new Date('2027-06-20T00:00:00Z'), amountMinor: 100n },
      { date: new Date('2027-01-01T00:00:00Z'), amountMinor: 500n },
    ];
    expect(ageBalance(150n, charges, now)).toMatchObject({
      days0To30Minor: 100n,
      over90DaysMinor: 50n,
      unattributedMinor: 0n,
    });
    expect(ageBalance(700n, charges, now).unattributedMinor).toBe(100n);
  });
});

const url = process.env['TEST_TENANT_DATABASE_URL'];
const describeLive = url ? describe : describe.skip;

describeLive('Live finance operations (POS-11 to POS-13, POS-18 to POS-23, POS-27)', () => {
  const db = url
    ? new TenantPrismaClient({ datasources: { db: { url } } })
    : (null as unknown as TenantPrismaClient);
  const idempotency = new IdempotencyService(new CryptoService());
  const inventory = new InventoryService(idempotency);
  const sales = new SalesService(idempotency, inventory);
  const returns = new ReturnsService(idempotency, inventory);
  const shifts = new ShiftsService(new CryptoService());
  const products = new ProductsService();
  const documents = new DocumentsService();
  const expenses = new ExpensesService();
  const reports = new ReportsService();
  const finance = new FinanceService(reports);
  const builder = new ReportBuilderService();
  const run = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

  // A dedicated branch keeps totals independent of the other suites
  let branchId = '';
  let warehouseId = '';
  let terminalId = '';
  let shiftId = '';
  let variantId = '';
  let user: AuthenticatedUser;
  const tenant = {
    tenantId: 'demo-restaurant-tenant',
    enabledModules: ['core.pos'],
    productEditionCode: 'retail',
    currencyCode: 'LKR',
    timezone: 'Asia/Colombo',
    isDemo: true,
  } as unknown as TenantContext;

  beforeAll(async () => {
    const owner = await db.user.findFirstOrThrow({
      where: { isActive: true, roles: { some: { role: { code: 'BRANCH_MANAGER' } } } },
    });
    const branch = await db.branch.create({
      data: {
        code: `F${run}`,
        name: `Finance ${run}`,
        address: 'Colombo',
        phone: '0112345678',
        warehouses: { create: { code: `W${run}`, name: 'Main' } },
        terminals: { create: { code: `T${run}`, name: 'Till' } },
      },
      include: { warehouses: true, terminals: true },
    });
    branchId = branch.id;
    warehouseId = branch.warehouses[0]!.id;
    terminalId = branch.terminals[0]!.id;
    user = {
      id: owner.id,
      email: owner.email,
      fullName: owner.fullName,
      roles: ['BUSINESS_OWNER'],
      permissions: [...DEFAULT_ROLE_PERMISSIONS.BUSINESS_OWNER],
      branchIds: [branchId],
      mfaVerified: true,
      sessionId: 's',
      tenantId: tenant.tenantId,
    };
    const shift = await shifts.openShift({
      db,
      actorUserId: user.id,
      input: { branchId, terminalId, openingFloatMinor: 100000 },
    });
    shiftId = shift.id;
    const tax = await db.taxRule.findUniqueOrThrow({ where: { code: 'VAT-18-EXCL' } });
    const uom = await db.unitOfMeasure.findFirstOrThrow();
    const product = await db.product.create({
      data: {
        name: `Finance item ${run}`,
        unitOfMeasureId: uom.id,
        taxRuleId: tax.id,
        variants: {
          create: { sku: `FIN-${run}`, name: 'Unit', costMinor: 4000n, sellingPriceMinor: 10000n },
        },
      },
      include: { variants: true },
    });
    variantId = product.variants[0]!.id;
    await db.inventoryBalance.create({
      data: { warehouseId, variantId, quantityOnHand: '100', weightedAvgCostMinor: 4000n },
    });
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const sell = async (key: string, quantity: string, referenceNo: string) => {
    const amountMinor = Number(quantity) * 11800;
    const res = await sales.checkout({
      db,
      tenant,
      user,
      input: {
        idempotencyKey: `${key}-${run}`,
        branchId,
        warehouseId,
        terminalId,
        registerShiftId: shiftId,
        holdOnly: false,
        invoiceDiscount: { type: 'NONE' },
        serviceChargeBps: 0,
        cashRoundingUnitMinor: 0,
        lines: [{ variantId, quantityDecimal: quantity, discount: { type: 'NONE' } }],
        payments: [{ method: 'CARD', amountMinor, referenceNo }],
      },
    });
    return res.data as unknown as { id: string; lines: Array<{ id: string }> };
  };
  const definition = () => ({
    dimensions: ['product' as const],
    metrics: ['quantity' as const, 'netSalesMinor' as const, 'cogsMinor' as const, 'grossProfitMinor' as const],
    from: new Date(Date.now() - 86400000).toISOString(),
    to: new Date(Date.now() + 86400000).toISOString(),
    limit: 50,
  });

  it('refunds the same units once and nets returns out of sales, tax and COGS', async () => {
    const sale = await sell('sale-a', '4', `REF-A-${run}`);
    const giveBack = (key: string) =>
      returns.processReturn({
        db,
        actorUserId: user.id,
        input: {
          idempotencyKey: `${key}-${run}`,
          originalSaleId: sale.id,
          warehouseId,
          reason: 'Finance test',
          refundMethod: 'CARD',
          lines: [
            { saleLineId: sale.lines[0]!.id, quantityDecimal: '3', disposition: 'RESTOCKABLE' },
          ],
        },
      });
    const race = await Promise.allSettled([giveBack('ret-a'), giveBack('ret-b')]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

    const summary = await reports.getSalesSummary({
      db,
      branchIds: [branchId],
      to: new Date(Date.now() + 60000).toISOString(),
    });
    expect(summary.totals).toMatchObject({
      netSalesMinor: 10000,
      cogsMinor: 4000,
      grossProfitMinor: 6000,
      refundsMinor: 35400,
    });
  });

  it('builds allowlisted reports that reconcile to posted sales, within the user branches', async () => {
    const result = await builder.run(db, [branchId], definition());
    expect(result.rows).toEqual([
      {
        product: expect.stringContaining(`FIN-${run}`),
        quantity: '4.0000',
        netSalesMinor: 40000,
        cogsMinor: 16000,
        grossProfitMinor: 24000,
      },
    ]);
    await expect(
      builder.run(db, [], { ...definition(), branchId }),
    ).rejects.toThrow('not authorised');
    expect((await builder.run(db, [], definition())).rows).toEqual([]);
    await expect(
      reports.getSalesSummary({ db, branchIds: [], branchId }),
    ).rejects.toThrow('not authorised');
    const day = await builder.run(db, [branchId], { ...definition(), dimensions: ['day', 'branch', 'cashier'] });
    expect(day.rows).toHaveLength(1);
    expect(await builder.exportCsv(db, [branchId], definition())).toContain('400.00');
  });

  it('matches settlements once and keeps manual payments unverified', async () => {
    const sale = await sell('sale-b', '1', `REF-B-${run}`);
    const input = {
      idempotencyKey: `settle-${run}`,
      branchId,
      batchRef: `ST-${run}`,
      method: 'CARD' as const,
      statementDate: new Date().toISOString(),
      feeMinor: 100,
      lines: [
        { referenceNo: `REF-B-${run}`, amountMinor: 11800 },
        { referenceNo: `REF-A-${run}`, amountMinor: 1 },
        { referenceNo: `NONE-${run}`, amountMinor: 500 },
      ],
    };
    const post = (over: object = {}) =>
      finance.createSettlement({
        db,
        branchIds: [branchId],
        actorUserId: user.id,
        input: { ...input, ...over },
      });
    const [first, second] = await Promise.all([post(), post()]);
    expect(first.id).toBe(second.id);
    const status = (ref: string) => first.lines.find((l) => l.referenceNo === `${ref}-${run}`)!;
    expect(status('REF-B').status).toBe('MATCHED');
    expect(status('REF-A').status).toBe('AMOUNT_MISMATCH');
    expect(status('NONE').status).toBe('UNMATCHED');

    const again = await post({ idempotencyKey: `settle2-${run}`, batchRef: `ST2-${run}` });
    expect(again.lines.find((l) => l.referenceNo === `REF-B-${run}`)!.status).toBe('UNMATCHED');
    const payment = await db.payment.findFirstOrThrow({ where: { saleId: sale.id } });
    expect(payment.verificationMode).toBe('MANUAL_EXTERNAL');

    const resolve = () =>
      finance.resolveSettlementLine({
        db,
        branchIds: [branchId],
        actorUserId: user.id,
        lineId: status('NONE').id,
        input: { note: 'Bank error confirmed' },
      });
    await resolve();
    await expect(resolve()).rejects.toThrow('already');
  });

  it('holds expenses for approval, posts the drawer once and bills recurring items once', async () => {
    const clerk = { id: user.id, branchIds: [branchId], canApprove: false };
    const manager = { ...clerk, canApprove: true };
    const pending = await expenses.create(db, clerk, {
      branchId,
      category: 'Transport',
      description: 'Three wheeler',
      amountMinor: 5000,
      paidFromCash: true,
      registerShiftId: shiftId,
    });
    expect(pending.status).toBe('PENDING_APPROVAL');
    expect((await expenses.list(db, clerk, branchId)).totalMinor).toBe(0);
    const decide = () => expenses.decide(db, manager, pending.id, { decision: 'APPROVED' });
    const race = await Promise.allSettled([decide(), decide()]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const shift = await db.registerShift.findUniqueOrThrow({ where: { id: shiftId } });
    expect(shift.expectedCashMinor).toBe(95000n);

    await expenses.createRecurring(db, manager, {
      branchId,
      category: 'Rent',
      description: 'Shop rent',
      amountMinor: 100000,
      dayOfMonth: 1,
    });
    const generate = () => expenses.generateRecurring(db, clerk, { branchId, periodKey: '2027-01' });
    const counts = await Promise.all([generate(), generate()]);
    expect(counts.reduce((sum, c) => sum + c.createdCount, 0)).toBe(1);
    await expect(
      expenses.decide(db, { ...manager, branchIds: [] }, pending.id, { decision: 'APPROVED' }),
    ).rejects.toThrow('not authorised');
  });

  it('charges the branch price while it is scheduled and the base price afterwards', async () => {
    const actor = { id: user.id, branchIds: [branchId] };
    const startsAt = new Date(Date.now() - 60_000).toISOString();
    const line = async () => {
      const page = (await products.listCatalogue({
        db,
        warehouseId,
        search: `FIN-${run}`,
        page: 1,
        pageSize: 5,
      })) as unknown as { items: Array<{ variants: Array<{ sellingPriceMinor: number }> }> };
      return page.items[0]!.variants[0]!.sellingPriceMinor;
    };
    // This user does not manage every branch, so an all-branch price is refused
    await expect(
      products.createScheduledPrice({ db, user: actor, input: { variantId, priceMinor: 1, startsAt } }),
    ).rejects.toThrow('every branch');
    const scheduled = await products.createScheduledPrice({
      db,
      user: actor,
      input: { variantId, branchId, priceMinor: 5000, startsAt },
    });
    expect(await line()).toBe(5000);
    // 5000 + 18% tax is enough only if checkout uses the scheduled price too
    const sale = await sales.checkout({
      db,
      tenant,
      user,
      input: {
        idempotencyKey: `sched-${run}`,
        branchId,
        warehouseId,
        terminalId,
        registerShiftId: shiftId,
        lines: [{ variantId, quantityDecimal: '1', discount: { type: 'NONE' } }],
        invoiceDiscount: { type: 'NONE' },
        serviceChargeBps: 0,
        cashRoundingUnitMinor: 0,
        payments: [{ method: 'CARD', amountMinor: 5900, referenceNo: `S-${run}` }],
        holdOnly: false,
      } as unknown as Parameters<typeof sales.checkout>[0]['input'],
    });
    expect(JSON.stringify(sale)).toContain('5900');
    await products.cancelScheduledPrice({ db, user: actor, id: scheduled.id });
    expect(await line()).toBe(10000);
  });

  it('numbers invoices in sequence without duplicates and prints them', async () => {
    const saved = await db.documentTemplate.findUnique({ where: { documentType: 'INVOICE' } });
    const prefix = `F${run.slice(-9)}`;
    const input = {
      title: 'Tax Invoice',
      headerText: null,
      termsText: '<b>Net 30</b>',
      footerText: null,
      showTaxNumber: true,
      showSignature: true,
      useSequence: true,
      prefix,
      nextNumber: 7,
    };
    const save = (nextNumber: number) =>
      documents.updateTemplate({
        db,
        documentType: 'INVOICE',
        actorUserId: user.id,
        input: { ...input, nextNumber },
      });
    try {
      await save(7);
      await Promise.all([sell('seq-a', '1', `QA-${run}`), sell('seq-b', '1', `QB-${run}`)]);
      const invoices = await db.invoice.findMany({
        where: { invoiceNumber: { startsWith: prefix } },
        orderBy: { invoiceNumber: 'asc' },
      });
      expect(invoices.map((i) => i.invoiceNumber)).toEqual([`${prefix}-000007`, `${prefix}-000008`]);
      await expect(save(8)).rejects.toThrow('cannot go below');
      const print = (branchIds: string[]) =>
        documents.render({
          db,
          tenant,
          user: { ...user, branchIds },
          documentType: 'INVOICE',
          id: invoices[0]!.saleId,
        });
      const { html } = await print([branchId]);
      expect(html).toContain(`${prefix}-000007`);
      expect(html).toContain('&lt;b&gt;Net 30&lt;/b&gt;');
      await expect(print([])).rejects.toThrow('not authorised');
    } finally {
      // Other suites share this database: put numbering back
      if (saved) await db.documentTemplate.update({ where: { id: saved.id }, data: saved });
      else await db.documentTemplate.deleteMany({ where: { documentType: 'INVOICE' } });
    }
  });

  it('quotes the customer price that checkout charges and refuses a higher payment', async () => {
    const customer = await db.customer.create({
      data: { code: `C${run}`, name: 'Quote customer', phone: `07${run.slice(-8)}` },
    });
    await db.customerPrice.create({ data: { customerId: customer.id, variantId, priceMinor: 8000n } });
    const cart = {
      branchId,
      customerId: customer.id,
      lines: [{ variantId, quantityDecimal: '2', discount: { type: 'NONE' } }],
      invoiceDiscount: { type: 'NONE' },
      serviceChargeBps: 0,
      cashRoundingUnitMinor: 0,
    };
    const quote = await sales.quote({
      db,
      user,
      input: cart as unknown as Parameters<typeof sales.quote>[0]['input'],
    });
    expect(quote.grandTotalMinor).toBe(18880);
    const pay = (amountMinor: number) =>
      sales.checkout({
        db,
        tenant,
        user,
        input: {
          ...cart,
          idempotencyKey: `quote-${amountMinor}-${run}`,
          warehouseId,
          terminalId,
          registerShiftId: shiftId,
          payments: [{ method: 'CARD', amountMinor, referenceNo: `QT-${amountMinor}-${run}` }],
          holdOnly: false,
        } as unknown as Parameters<typeof sales.checkout>[0]['input'],
      });
    // 23600 is the list-price total the POS used to collect
    await expect(pay(23600)).rejects.toThrow('too high');
    await expect(pay(18880)).resolves.toBeDefined();
  });

  it('sells a held bill once and closes it', async () => {
    const checkout = (key: string, extra: { holdOnly: boolean; resumesHeldSaleId?: string }) =>
      sales.checkout({
        db,
        tenant,
        user,
        input: {
          idempotencyKey: `${key}-${run}`,
          branchId,
          warehouseId,
          terminalId,
          registerShiftId: shiftId,
          invoiceDiscount: { type: 'NONE' },
          serviceChargeBps: 0,
          cashRoundingUnitMinor: 0,
          lines: [{ variantId, quantityDecimal: '1', discount: { type: 'NONE' } }],
          payments: extra.holdOnly
            ? []
            : [
                { method: 'CARD', amountMinor: 10000, referenceNo: `${key}-${run}` },
                { method: 'LANKA_QR', amountMinor: 1800, referenceNo: `${key}-qr-${run}` },
              ],
          ...extra,
        },
      });
    const held = (await checkout('hold', { holdOnly: true })).data as unknown as { id: string };
    const attempts = await Promise.allSettled([
      checkout('resume-1', { holdOnly: false, resumesHeldSaleId: held.id }),
      checkout('resume-2', { holdOnly: false, resumesHeldSaleId: held.id }),
    ]);
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    expect((await db.sale.findUniqueOrThrow({ where: { id: held.id } })).status).toBe('VOIDED');
  });

  it('refuses records and warehouses of other branches', async () => {
    const guard = new BranchScopeGuard();
    const check = (branchIds: string[], request: object) =>
      guard.canActivate({
        switchToHttp: () => ({
          getRequest: () => ({ tenantDb: db, user: { ...user, branchIds }, ...request }),
        }),
      } as unknown as Parameters<typeof guard.canActivate>[0]);
    for (const request of [
      { query: { branchId } },
      { query: { branchId: ['x', branchId] } },
      { body: { warehouseId } },
      { params: { shiftId } },
    ]) {
      await expect(check(['x'], request)).rejects.toThrow('not authorised');
      await expect(check(['x', branchId], request)).resolves.toBe(true);
    }
  });

  it('closes a shift with a cash difference only when a manager approves', async () => {
    const close = (extra: object, canApproveVariance = false) =>
      shifts.closeShift({
        db,
        shiftId,
        actorUserId: user.id,
        input: { actualCashMinor: 1, ...extra },
        canApproveVariance,
      });
    await expect(close({ notes: 'Short' })).rejects.toThrow('manager');
    await expect(close({}, true)).rejects.toThrow('reason');
    await expect(
      close({
        notes: 'Short',
        managerApproval: { managerEmail: 'nobody@example.com', passwordOrPin: 'wrong-pin' },
      }),
    ).rejects.toThrow('Invalid manager');
    const shift = await db.registerShift.findUniqueOrThrow({ where: { id: shiftId } });
    expect(shift.status).toBe('OPEN');
  });

  it('counts a concurrent cash movement in the closing variance', async () => {
    const results = await Promise.allSettled([
      shifts.recordCashMovement({
        db,
        shiftId,
        actorUserId: user.id,
        input: { type: 'CASH_IN', amountMinor: 1000, reason: 'Change' },
      }),
      shifts.closeShift({
        db,
        shiftId,
        actorUserId: user.id,
        input: { actualCashMinor: 95000, notes: 'Counted twice' },
        canApproveVariance: true,
      }),
    ]);
    const moved = results[0].status === 'fulfilled';
    const shift = await db.registerShift.findUniqueOrThrow({ where: { id: shiftId } });
    expect(shift.status).toBe('CLOSED');
    expect(shift.varianceMinor).toBe(moved ? -1000n : 0n);
    expect(shift.expectedCashMinor + shift.varianceMinor!).toBe(shift.actualCashMinor);
  });
});
