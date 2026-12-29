import { ControlPrismaClient } from '@nexora/db-control';
import type { ControlPrismaService } from '../common/prisma/control-prisma.service';
import { CryptoService } from '../common/crypto/crypto.service';
import { DemoPortalController } from '../modules/demo-accounts/demo-portal.controller';
import {
  addBillingPeriod,
  CommercialService,
  resolveSubscriptionStatus,
} from '../modules/tenants/commercial.service';
import { ControlPlaneService } from '../modules/tenants/control-plane.service';

describe('billing period rules', () => {
  it('clamps month ends and leap days', () => {
    expect(addBillingPeriod(new Date('2027-01-31T00:00:00Z'), 'MONTHLY').toISOString()).toBe(
      '2027-02-28T00:00:00.000Z',
    );
    expect(addBillingPeriod(new Date('2028-02-29T00:00:00Z'), 'ANNUAL').toISOString()).toBe(
      '2029-02-28T00:00:00.000Z',
    );
  });

  it('derives lifecycle status from dates', () => {
    const now = new Date('2027-06-15T00:00:00Z');
    const at = (iso: string) => resolveSubscriptionStatus(new Date(iso), 14, now);
    expect(at('2027-12-01T00:00:00Z')).toBe('ACTIVE');
    expect(at('2027-07-01T00:00:00Z')).toBe('RENEWAL_DUE');
    expect(at('2027-06-10T00:00:00Z')).toBe('GRACE_PERIOD');
    expect(at('2027-05-01T00:00:00Z')).toBe('SUSPENDED');
  });
});

const url = process.env['TEST_CONTROL_DATABASE_URL'];
const describeLive = url ? describe : describe.skip;

describeLive('Live commercial lifecycle (SA-09 to SA-17)', () => {
  const db = url
    ? new ControlPrismaClient({ datasources: { db: { url } } })
    : (null as unknown as ControlPrismaClient);
  const prisma = db as unknown as ControlPrismaService;
  const crypto = new CryptoService();
  const control = new ControlPlaneService(prisma, crypto);
  const service = new CommercialService(prisma);
  const run = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  let adminUserId = '';
  let clientId = '';
  let planId = '';
  let addOnId = '';

  const quote = (over: object = {}) =>
    service.createQuotation({
      adminUserId,
      input: {
        clientId,
        planOfferingId: planId,
        billingPeriod: 'ANNUAL',
        addOns: [{ offeringId: addOnId, quantity: 2 }],
        extraLines: [
          { kind: 'HARDWARE', description: 'Receipt printer', quantity: 3, unitPriceMinor: 4500050 },
        ],
        discountMinor: 150,
        validUntil: new Date(Date.now() + 14 * 86400000).toISOString(),
        ...over,
      },
    });

  beforeAll(async () => {
    adminUserId = (await db.adminUser.findFirstOrThrow({ where: { isActive: true } })).id;
    const client = (await control.createClient({
      adminUserId,
      input: {
        businessName: `Commercial Test ${run}`,
        businessCategory: 'Retail',
        contactName: 'Test Contact',
        contactEmail: `c-${run}@example.lk`,
        contactPhone: '0771234567',
        address: 'Colombo 05',
        productEditionCode: 'retail',
        subdomain: `com-${run}`,
        branchLimit: 2,
        terminalLimit: 4,
        setupFeeMinor: 0,
        annualFeeMinor: 6000000,
      },
    })) as unknown as { id: string };
    clientId = client.id;
    const plan = await service.createOffering({
      adminUserId,
      input: {
        code: `PLAN-${run}`,
        kind: 'PLAN',
        name: 'Retail Standard',
        description: 'Retail plan for tests',
        productEditionCode: 'retail',
        branchLimit: 2,
        terminalLimit: 4,
        userLimit: 10,
        prices: [
          { billingPeriod: 'ANNUAL', setupFeeMinor: 1000000, recurringFeeMinor: 9000000 },
          { billingPeriod: 'MONTHLY', setupFeeMinor: 0, recurringFeeMinor: 800000 },
        ],
      },
    });
    planId = plan.id;
    const addOn = await service.createOffering({
      adminUserId,
      input: {
        code: `ADD-${run}`,
        kind: 'ADD_ON',
        name: 'Extra branch',
        description: 'One more branch',
        branchLimit: 1,
        prices: [{ billingPeriod: 'ANNUAL', setupFeeMinor: 0, recurringFeeMinor: 2000000 }],
      },
    });
    addOnId = addOn.id;
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('keeps a quote price after the catalogue price changes', async () => {
    const q = await quote();
    // 9,000,000 + 1,000,000 + 2 x 2,000,000 + 3 x 4,500,050 - 150
    expect(Number(q.totalMinor)).toBe(27_500_000);
    expect(Number(q.recurringMinor)).toBe(13_000_000);
    await service.addPriceVersion({
      offeringId: planId,
      adminUserId,
      input: { billingPeriod: 'ANNUAL', setupFeeMinor: 0, recurringFeeMinor: 9900000 },
    });
    const stored = await db.commercialQuotation.findUniqueOrThrow({ where: { id: q.id } });
    expect(stored.totalMinor).toBe(27_500_000n);
    const revised = await quote({ revisesQuotationId: q.id });
    expect(revised.revision).toBe(2);
    expect(Number(revised.recurringMinor)).toBe(13_900_000);
    expect(
      (await db.commercialQuotation.findUniqueOrThrow({ where: { id: q.id } })).status,
    ).toBe('SUPERSEDED');
    await db.commercialQuotation.update({ where: { id: revised.id }, data: { status: 'REJECTED' } });
  });

  it('rejects healthcare quotes, unapproved acceptance and publishing a TESTING edition', async () => {
    const clinic = await service.createOffering({
      adminUserId,
      input: {
        code: `CLN-${run}`,
        kind: 'PLAN',
        name: 'Clinic plan',
        description: 'Must never be sold yet',
        productEditionCode: 'clinic',
        prices: [{ billingPeriod: 'ANNUAL', setupFeeMinor: 0, recurringFeeMinor: 1 }],
      },
    });
    await expect(quote({ planOfferingId: clinic.id })).rejects.toThrow('Healthcare');
    const q = await quote();
    await expect(
      service.acceptQuotation({
        quotationId: q.id,
        adminUserId,
        input: { contractRef: `NO-${run}`, effectiveFrom: new Date().toISOString() },
      }),
    ).rejects.toThrow('approved');
    await expect(
      service.updateOffering({ offeringId: planId, adminUserId, input: { isPublic: true } }),
    ).rejects.toThrow('AVAILABLE');
  });

  it('accepts once under concurrency, then renews and bills each period once', async () => {
    const q = await quote();
    await service.decideQuotation({ quotationId: q.id, decision: 'APPROVED', adminUserId });
    const effectiveFrom = new Date(Date.now() - 340 * 86400000).toISOString();
    const accept = () =>
      service.acceptQuotation({
        quotationId: q.id,
        adminUserId,
        input: { contractRef: `CON-${run}`, effectiveFrom },
      });
    const results = await Promise.all([accept(), accept()]);
    expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);

    const subs = await db.subscription.findMany({
      where: { clientId, status: { not: 'CANCELLED' } },
      include: { invoices: true, contract: true },
    });
    expect(subs).toHaveLength(1);
    const sub = subs[0]!;
    expect(sub.invoices.map((i) => i.amountMinor)).toEqual([q.totalMinor].map(BigInt));
    expect(sub.contract?.effectiveFrom).toEqual(sub.startDate);
    expect(sub.branchLimit).toBe(4);

    const renew = () =>
      service.renewSubscription({
        subscriptionId: sub.id,
        adminUserId,
        input: { expectedRenewalDate: sub.renewalDate.toISOString() },
      });
    const renewals = await Promise.all([renew(), renew()]);
    expect(renewals.map((r) => r.replayed).sort()).toEqual([false, true]);
    expect(await db.nexoraInvoice.count({ where: { subscriptionId: sub.id } })).toBe(2);
    await expect(
      service.renewSubscription({
        subscriptionId: sub.id,
        adminUserId,
        input: { expectedRenewalDate: String(renewals[0]!.subscription.renewalDate) },
      }),
    ).rejects.toThrow('60 days');
  });

  it('blocks a downgrade below the configured limits', async () => {
    const small = await service.createOffering({
      adminUserId,
      input: {
        code: `SMALL-${run}`,
        kind: 'PLAN',
        name: 'Retail Small',
        description: 'Too small for this client',
        productEditionCode: 'retail',
        branchLimit: 1,
        terminalLimit: 1,
        userLimit: 1,
        prices: [{ billingPeriod: 'ANNUAL', setupFeeMinor: 0, recurringFeeMinor: 100 }],
      },
    });
    const sub = await db.subscription.findFirstOrThrow({
      where: { clientId, status: { not: 'CANCELLED' } },
    });
    await expect(
      service.changePlan({
        subscriptionId: sub.id,
        adminUserId,
        input: { offeringId: small.id, billingPeriod: 'ANNUAL', reason: 'Downgrade test' },
      }),
    ).rejects.toThrow('terminals 4 > 1');
  });

  it('never overpays an invoice, and reports reconcile to invoices', async () => {
    const before = await service.getReport();
    const inv = await control.createNexoraInvoice({
      adminUserId,
      input: {
        clientId,
        description: 'Concurrency invoice',
        amountMinor: 1000,
        dueDate: new Date(Date.now() + 86400000).toISOString(),
      },
    });
    const pay = (key: string, amountMinor = 700) =>
      control.recordNexoraPayment({
        invoiceId: inv.id,
        adminUserId,
        input: { amountMinor, method: 'CASH', idempotencyKey: `${key}-${run}` },
      });
    const race = await Promise.allSettled([pay('pay-a'), pay('pay-b')]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const winner = race[0]!.status === 'fulfilled' ? 'pay-a' : 'pay-b';
    await pay(winner); // replay
    await expect(pay(winner, 1)).rejects.toThrow('different payment');
    expect((await db.nexoraInvoice.findUniqueOrThrow({ where: { id: inv.id } })).paidMinor).toBe(700n);

    const credit = (amountMinor: number, key: string) =>
      service.createCredit({
        invoiceId: inv.id,
        adminUserId,
        input: { amountMinor, reason: 'Service credit', idempotencyKey: `${key}-${run}` },
      });
    await expect(credit(301, 'credit-over')).rejects.toThrow('exceeds');
    await credit(100, 'credit-one');
    await credit(100, 'credit-one');
    const after = await service.getReport();
    expect(after.outstandingMinor - before.outstandingMinor).toBe(200);
    expect(after.collectedMinor - before.collectedMinor).toBe(700);
    expect(after.creditedMinor - before.creditedMinor).toBe(100);
    const overview = await control.getOverviewMetrics();
    expect(overview.billing.outstandingMinor).toBe(after.outstandingMinor);
  });

  it('deduplicates lead retries and converts a trial once under concurrency', async () => {
    const portal = new DemoPortalController(prisma, crypto, service);
    const request = () =>
      portal.requestTrial({
        businessName: `Lead ${run}`,
        contactName: 'Lead Person',
        contactEmail: `lead-${run}@example.lk`,
        contactPhone: '0771234567',
        productEditionCode: 'retail',
        durationDays: 7,
        marketingOptIn: false,
      } as Parameters<typeof portal.requestTrial>[0]);
    const [a, b] = await Promise.all([request(), request()]);
    expect(a.requestId).toBe(b.requestId);

    const trial = (await control.createPrivateTrial({
      adminUserId,
      input: {
        businessName: `Trial ${run}`,
        contactName: 'Trial Person',
        contactEmail: `trial-${run}@example.lk`,
        contactPhone: '0771234567',
        productEditionCode: 'retail',
        durationDays: 7,
        maxRecords: 1000,
      },
    })) as unknown as { demoAccount: { id: string } };
    const convert = () =>
      control.convertTrialToPaidClient({
        demoId: trial.demoAccount.id,
        adminUserId,
        input: {
          subdomain: `conv-${run}`,
          businessCategory: 'Retail',
          address: 'Kandy',
          branchLimit: 1,
          terminalLimit: 1,
          setupFeeMinor: 0,
          annualFeeMinor: 0,
        },
      });
    const [x, y] = await Promise.all([convert(), convert()]);
    expect(x.convertedClient.id).toBe(y.convertedClient.id);
    expect(JSON.stringify([x, y])).not.toContain('encryptedDbUri');
  });
});
