import { ConflictException, ForbiddenException } from '@nestjs/common';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_CODES } from '@nexora/permissions';
import { CryptoService } from '../../../common/crypto/crypto.service';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { RestaurantKdsGateway } from './restaurant-kds.gateway';
import { RestaurantService } from './restaurant.service';

describe('Idempotency & Restaurant Concurrency Safeguards', () => {
  const crypto = new CryptoService();
  const idempotency = new IdempotencyService(crypto);

  it('prevents duplicate checkout / KOT execution on repeated idempotencyKey', async () => {
    const store = new Map<string, { requestHash: string; responseBody: unknown }>();
    const mockDb = {
      idempotencyRecord: {
        findUnique: jest.fn(({ where }) => {
          const rec = store.get(`${where.scope_key.scope}:${where.scope_key.key}`);
          return Promise.resolve(rec ?? null);
        }),
        upsert: jest.fn(({ where, create }) => {
          store.set(`${where.scope_key.scope}:${where.scope_key.key}`, {
            requestHash: create.requestHash,
            responseBody: create.responseBody,
          });
          return Promise.resolve(create);
        }),
      },
    };

    const handler = jest.fn().mockResolvedValue({ ticketNumber: 'KOT-001' });
    const payload = { orderId: 'ord-1', notes: 'No onions' };

    const first = await idempotency.execute({
      db: mockDb as never,
      scope: 'RESTAURANT_KOT:ord-1',
      key: 'idem-key-12345678',
      payload,
      handler,
    });
    const replay = await idempotency.execute({
      db: mockDb as never,
      scope: 'RESTAURANT_KOT:ord-1',
      key: 'idem-key-12345678',
      payload,
      handler,
    });

    expect(first.replayed).toBe(false);
    expect(replay.replayed).toBe(true);
    expect(replay.data).toEqual({ ticketNumber: 'KOT-001' });
    expect(handler).toHaveBeenCalledTimes(1);

    // Reusing the exact same key with a DIFFERENT payload must fail with 409 Conflict
    await expect(
      idempotency.execute({
        db: mockDb as never,
        scope: 'RESTAURANT_KOT:ord-1',
        key: 'idem-key-12345678',
        payload: { orderId: 'ord-1', notes: 'Tampered payload' },
        handler,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects concurrent waiter edits on the same table when expectedVersion is stale', async () => {
    const service = new RestaurantService(
      idempotency,
      {} as never,
      new RestaurantKdsGateway(),
      crypto,
    );
    const mockDb = {
      restaurantOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ord-1',
          status: 'OPEN',
          version: 3, // Server already advanced to version 3
        }),
      },
    };

    await expect(
      service.addOrderItems({
        db: mockDb as never,
        orderId: 'ord-1',
        user: {
          id: 'waiter-1',
          email: 'waiter@demo.nexorapos.lk',
          fullName: 'Waiter',
          roles: [ROLE_CODES.WAITER],
          permissions: [...DEFAULT_ROLE_PERMISSIONS[ROLE_CODES.WAITER]],
          branchIds: ['b1'],
          mfaVerified: true,
          sessionId: 's1',
          tenantId: 't1',
        },
        input: {
          expectedVersion: 2, // Stale version from second waiter!
          items: [
            {
              variantId: '00000000-0000-0000-0000-000000000001',
              quantityDecimal: '1',
              courseNo: 1,
              modifierIds: [],
            },
          ],
        },
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks kitchen staff from cancelling a dispatched KOT without manager approval permission', async () => {
    const service = new RestaurantService(
      idempotency,
      {} as never,
      new RestaurantKdsGateway(),
      crypto,
    );
    const mockDb = {
      kitchenTicket: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'kot-1',
          branchId: 'b1',
          status: 'PENDING',
        }),
      },
    };

    await expect(
      service.updateKotStatus({
        db: mockDb as never,
        tenant: {
          tenantId: 't1',
          subdomain: 'demo',
          businessName: 'Demo',
          environment: 'DEMO',
          productEditionCode: 'restaurant',
          enabledModules: ['restaurant.kds'],
          currencyCode: 'LKR',
          timezone: 'Asia/Colombo',
          databaseRef: 'demo',
          isDemo: true,
        },
        ticketId: 'kot-1',
        user: {
          id: 'kitchen-1',
          email: 'kitchen@demo.nexorapos.lk',
          fullName: 'Chef',
          roles: [ROLE_CODES.KITCHEN_STAFF],
          permissions: [...DEFAULT_ROLE_PERMISSIONS[ROLE_CODES.KITCHEN_STAFF]],
          branchIds: ['b1'],
          mfaVerified: true,
          sessionId: 's2',
          tenantId: 't1',
        },
        input: { status: 'CANCELLED', cancellationReason: 'Guest changed mind' },
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
