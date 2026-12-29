import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import type { TenantContext } from '@nexora/types';
import { z } from 'zod';
import { ControlPrismaService } from '../../common/prisma/control-prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';

export const registerDevice = z
  .object({
    branchId: z.string().uuid(),
    terminalId: z.string().uuid(),
    name: z.string().trim().min(2).max(80),
    printerId: z.string().uuid().optional(),
  })
  .strict();
export const deviceFilter = z
  .object({
    query: z.string().trim().max(80).optional(),
    page: z
      .string()
      .regex(/^[1-9]\d{0,4}$/)
      .optional(),
  })
  .strict();
export const pairDevice = z
  .object({ branchId: z.string().uuid(), code: z.string().regex(/^[a-f0-9]{32}$/) })
  .strict();
export const heartbeat = z
  .object({
    branchId: z.string().uuid(),
    bridgeVersion: z
      .string()
      .regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/)
      .optional(),
  })
  .strict();
const publicFields = {
  id: true,
  tenantId: true,
  branchId: true,
  terminalId: true,
  printerId: true,
  environment: true,
  name: true,
  pairedAt: true,
  pairingExpiresAt: true,
  createdAt: true,
  lastSeenAt: true,
  bridgeVersion: true,
  revokedAt: true,
  activity: {
    select: { id: true, action: true, createdAt: true },
    take: 15,
    orderBy: { createdAt: 'desc' },
  },
} as const;
type Scope = { tenantId: string; branchId: string };
@Injectable()
export class DevicesService {
  constructor(
    private readonly db: ControlPrismaService,
    private readonly crypto: CryptoService,
  ) {}
  async list(filter: z.infer<typeof deviceFilter>, scope?: Scope) {
    const q = filter.query;
    const where = {
      ...scope,
      OR: q
        ? [
            { name: { contains: q, mode: 'insensitive' as const } },
            { tenantId: q },
            { branchId: q },
            { terminalId: q },
          ]
        : undefined,
    };
    const [items, total] = await this.db.$transaction([
      this.db.managedDevice.findMany({
        where,
        select: publicFields,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (Number(filter.page ?? 1) - 1) * 20,
        take: 20,
      }),
      this.db.managedDevice.count({ where }),
    ]);
    return { items, total };
  }
  async register(
    db: TenantPrismaClient,
    tenant: TenantContext,
    actorId: string,
    input: z.infer<typeof registerDevice>,
  ) {
    const { branchId, terminalId, printerId } = input;
    const terminal = await db.terminal.findFirst({
      where: { id: terminalId, branchId, isActive: true, branch: { isActive: true } },
      select: { id: true },
    });
    if (
      !terminal ||
      (printerId &&
        !(await db.printerProfile.findFirst({
          where: { id: printerId, isActive: true, branchId },
          select: { id: true },
        })))
    )
      throw new NotFoundException('Select an active terminal and printer in this branch');
    const code = this.crypto.generateOpaqueToken(16);
    const expires = new Date(Date.now() + 600000);
    try {
      const device = await this.db.managedDevice.create({
        data: {
          ...input,
          tenantId: tenant.tenantId,
          environment: tenant.environment,
          pairingDigest: this.crypto.sha256Hex(code),
          pairingExpiresAt: expires,
          activity: { create: { actorId, action: 'REGISTERED' } },
        },
        select: { id: true },
      });
      return { id: device.id, code, expires };
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new ConflictException(
          'Revoke the existing device on this terminal before registering another',
        );
      throw error;
    }
  }
  async pair(scope: Scope, actorId: string, code: string) {
    const credential = this.crypto.generateOpaqueToken();
    const now = new Date();
    const digest = this.crypto.sha256Hex(code);
    const id = await this.db.$transaction(async (tx) => {
      const row = await tx.managedDevice.findFirst({
        where: { ...scope, pairingDigest: digest },
        select: { id: true },
      });
      if (!row) throw new ForbiddenException('Invalid or expired pairing code');
      const changed = await tx.managedDevice.updateMany({
        where: {
          ...scope,
          id: row.id,
          pairingDigest: digest,
          pairingExpiresAt: { gt: now },
          pairedAt: null,
          revokedAt: null,
        },
        data: {
          pairingDigest: null,
          pairingExpiresAt: null,
          pairedAt: now,
          lastSeenAt: now,
          credentialDigest: this.crypto.sha256Hex(credential),
        },
      });
      if (!changed.count) throw new ForbiddenException('Invalid or expired pairing code');
      await tx.deviceActivity.create({ data: { deviceId: row.id, actorId, action: 'PAIRED' } });
      return row.id;
    });
    return { credential, id };
  }
  async rotate(scope: Scope, actorId: string, credential?: string) {
    if (!credential) throw new ForbiddenException('Pair this browser first');
    const next = this.crypto.generateOpaqueToken();
    const lifetime = 30 * 86400000;
    return this.db.$transaction(async (tx) => {
      const where = {
        ...scope,
        credentialDigest: this.crypto.sha256Hex(credential),
        revokedAt: null,
        pairedAt: { gt: new Date(Date.now() - lifetime) },
      };
      const device = await tx.managedDevice.findFirst({
        where,
        select: { id: true, pairedAt: true },
      });
      if (!device?.pairedAt) throw new ForbiddenException('No active pairing for this browser');
      const result = await tx.managedDevice.updateMany({
        where: { ...where, id: device.id },
        data: { credentialDigest: this.crypto.sha256Hex(next) },
      });
      if (!result.count) throw new ConflictException('Pairing changed during rotation');
      await tx.deviceActivity.create({
        data: { deviceId: device.id, actorId, action: 'CREDENTIAL_ROTATED' },
      });
      return { credential: next, expiresAt: device.pairedAt.getTime() + lifetime };
    });
  }
  async ping(scope: Scope, credential: string | undefined, bridgeVersion?: string) {
    if (!credential) throw new ForbiddenException('Pair this browser first');
    const result = await this.db.managedDevice.updateMany({
      where: {
        ...scope,
        credentialDigest: this.crypto.sha256Hex(credential),
        revokedAt: null,
        pairedAt: { gt: new Date(Date.now() - 30 * 86400000) },
      },
      data: { lastSeenAt: new Date(), bridgeVersion: bridgeVersion ?? null },
    });
    if (!result.count) throw new ForbiddenException('Device is not paired or has been revoked');
    return { accepted: true };
  }
  async revoke(id: string, actorId: string, scope?: Scope) {
    return this.db.$transaction(async (tx) => {
      const result = await tx.managedDevice.updateMany({
        where: { ...scope, id, revokedAt: null },
        data: {
          revokedAt: new Date(),
          pairingExpiresAt: null,
          pairingDigest: null,
          credentialDigest: null,
        },
      });
      if (!result.count) throw new NotFoundException('Device missing or already revoked');
      await tx.deviceActivity.create({
        data: { deviceId: id, actorId, action: scope ? 'REVOKED' : 'ADMIN_REVOKED' },
      });
      if (!scope)
        await tx.adminAuditLog.create({
          data: {
            adminUserId: actorId,
            entityType: 'ManagedDevice',
            entityId: id,
            action: 'DEVICE.REVOKED',
          },
        });
      return result;
    });
  }
}
