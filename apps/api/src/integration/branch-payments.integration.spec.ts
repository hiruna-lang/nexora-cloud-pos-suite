import { randomUUID } from 'node:crypto';
import { TenantPrismaClient } from '@nexora/db-tenant';
import {
  paymentPolicySchema,
  requirePaymentMethods,
  savePaymentPolicy,
} from '../modules/branches/payment-policy';

const url = process.env['TEST_TENANT_DATABASE_URL'];
const live = url ? describe : describe.skip;

live('branch payment methods', () => {
  const db = new TenantPrismaClient({ datasources: { db: { url } } });
  afterAll(async () => {
    await db.$disconnect();
  });
  it('rejects stale changes, disabled split tenders and unaudited updates', async () => {
    const actor = await db.user.findFirstOrThrow({ where: { isActive: true } });
    const branch = await db.branch.create({
      data: {
        code: 'P' + randomUUID().slice(0, 8),
        name: 'Payment test branch',
        address: 'Fixture',
        phone: '0000000000',
      },
    });
    const input = paymentPolicySchema.parse({ methods: ['CASH'], version: 1 });
    const write = () => savePaymentPolicy(db, branch.id, actor.id, input);
    const race = await Promise.allSettled([write(), write()]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      await db.auditEvent.count({
        where: { entityId: branch.id, action: 'BRANCH.PAYMENT_METHODS_UPDATED' },
      }),
    ).toBe(1);
    await expect(
      db.$transaction((tx) =>
        requirePaymentMethods(tx, branch.id, [{ method: 'CASH' }, { method: 'CARD' }]),
      ),
    ).rejects.toThrow('unavailable');
    await expect(
      db.$transaction((tx) => requirePaymentMethods(tx, branch.id, [{ method: 'CASH' }])),
    ).resolves.toBeUndefined();
  });
});

it('prevents duplicate or unusable payment selections and unknown payload fields', () => {
  for (const methods of [[], ['CASH', 'CASH'], ['CHEQUE'], ['INVALID']]) {
    expect(paymentPolicySchema.safeParse({ methods, version: 1 }).success).toBe(false);
  }
  expect(
    paymentPolicySchema.safeParse({ methods: ['CARD'], version: 1, tenantId: 'other' }).success,
  ).toBe(false);
});
