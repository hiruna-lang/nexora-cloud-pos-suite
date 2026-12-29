import { randomUUID } from 'node:crypto';
import { ControlPrismaClient } from '@nexora/db-control';
import { TenantPrismaClient } from '@nexora/db-tenant';
import type { TenantContext } from '@nexora/types';
import { DevicesService } from '../modules/printing/devices.service';
import { CryptoService } from '../common/crypto/crypto.service';
import type { ControlPrismaService } from '../common/prisma/control-prisma.service';

const control = process.env.TEST_CONTROL_DATABASE_URL;
const tenant = process.env.TEST_TENANT_DATABASE_URL;
const live = control && tenant ? describe : describe.skip;
live('managed device credentials', () => {
  const db = new ControlPrismaClient({ datasources: { db: { url: control } } });
  const store = new TenantPrismaClient({ datasources: { db: { url: tenant } } });
  const service = new DevicesService(db as ControlPrismaService, new CryptoService());
  afterAll(async () => {
    await Promise.all([db.$disconnect(), store.$disconnect()]);
  });
  it('checks branch, consumes one code concurrently, isolates tenants and revokes', async () => {
    const terminal = await store.terminal.findFirstOrThrow({
      where: { isActive: true, branch: { isActive: true } },
    });
    const scope = { tenantId: randomUUID(), branchId: terminal.branchId };
    const context = { ...scope, environment: 'DEMO' } as unknown as TenantContext;
    const input = { name: 'Browser fixture', terminalId: terminal.id, branchId: scope.branchId };
    const actor = randomUUID();
    await expect(
      service.register(store, context, actor, { ...input, branchId: randomUUID() }),
    ).rejects.toThrow();
    const registration = await service.register(store, context, actor, input);
    await expect(service.register(store, context, actor, input)).rejects.toThrow('existing device');
    const other = { ...scope, tenantId: randomUUID() };
    await expect(service.pair(other, actor, registration.code)).rejects.toThrow();
    const pair = () => service.pair(scope, actor, registration.code);
    const race = await Promise.allSettled([pair(), pair()]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const winner = race.find((r) => r.status === 'fulfilled');
    if (winner?.status !== 'fulfilled') throw Error('No device paired');
    const token = winner.value.credential;
    await expect(service.ping(other, token)).rejects.toThrow();
    await service.ping(scope, token, '0.1.0');
    const list = await service.list({}, scope);
    expect(list.items[0]?.bridgeVersion).toBe('0.1.0');
    expect(JSON.stringify(list)).not.toMatch(/Digest|credential|pairingCode/);
    await expect(service.revoke(registration.id, actor, other)).rejects.toThrow();
    await expect(service.rotate(other, actor, token)).rejects.toThrow();
    await expect(
      service.rotate({ ...scope, branchId: randomUUID() }, actor, token),
    ).rejects.toThrow();
    const rotate = () => service.rotate(scope, actor, token);
    const results = await Promise.allSettled([rotate(), rotate()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rotated = results.find((r) => r.status === 'fulfilled');
    if (rotated?.status !== 'fulfilled') throw Error('Rotation failed');
    expect(
      await db.deviceActivity.count({
        where: { deviceId: registration.id, action: 'CREDENTIAL_ROTATED' },
      }),
    ).toBe(1);
    await expect(service.ping(scope, token)).rejects.toThrow();
    await service.ping(scope, rotated.value.credential);
    const admin = await db.adminUser.findFirstOrThrow();
    await service.revoke(registration.id, admin.id);
    await expect(service.ping(scope, token)).rejects.toThrow();
    await expect(service.rotate(scope, actor, rotated.value.credential)).rejects.toThrow();
    await expect(service.ping(scope, rotated.value.credential)).rejects.toThrow();
    const second = await service.register(store, context, actor, input);
    await db.managedDevice.update({
      where: { id: second.id },
      data: { pairingExpiresAt: new Date(0) },
    });
    await expect(service.pair(scope, actor, second.code)).rejects.toThrow();
    await service.revoke(second.id, actor, scope);
  });
});
