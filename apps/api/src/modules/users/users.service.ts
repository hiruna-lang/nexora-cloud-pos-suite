import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import {
  getRolesForProductEdition,
  TENANT_COMMERCIAL_PERMISSION_CODES,
} from '@nexora/permissions';
import type { TenantContext } from '@nexora/types';
import type {
  AdminResetPasswordInput,
  ChangePasswordInput,
  CreateTenantUserInput,
  UpdateRolePermissionsInput,
} from '@nexora/validation';
import { CryptoService } from '../../common/crypto/crypto.service';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';

@Injectable()
export class UsersService {
  constructor(private readonly crypto: CryptoService) {}

  async listUsers(db: TenantPrismaClient) {
    const users = await db.user.findMany({
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        mfaEnabled: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        roles: { include: { role: { select: { id: true, code: true, name: true } } } },
        branches: { include: { branch: { select: { id: true, code: true, name: true } } } },
      },
      orderBy: { fullName: 'asc' },
    });
    return serializeSafeJson(users);
  }

  async listEditionRoles(db: TenantPrismaClient, tenant: TenantContext) {
    const allowedCodes = getRolesForProductEdition(tenant.productEditionCode);
    const roles = await db.role.findMany({
      where: { code: { in: allowedCodes } },
      orderBy: { code: 'asc' },
    });
    return serializeSafeJson(roles);
  }

  async createUser(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    input: CreateTenantUserInput;
    actorUserId: string;
  }) {
    const email = params.input.email.toLowerCase();
    const existing = await params.db.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException({ code: 'EMAIL_EXISTS', message: 'Email is already registered' });
    }

    const allowedRoles = new Set<string>(getRolesForProductEdition(params.tenant.productEditionCode));
    const invalidRole = params.input.roleCodes.find((r) => !allowedRoles.has(r));
    if (invalidRole) {
      throw new BadRequestException({
        code: 'ROLE_NOT_ALLOWED_FOR_EDITION',
        message: `Role "${invalidRole}" is not applicable to ${params.tenant.productEditionCode}`,
      });
    }

    const roleRows = await params.db.role.findMany({
      where: { code: { in: params.input.roleCodes } },
    });
    if (roleRows.length === 0) {
      throw new BadRequestException({ code: 'ROLES_NOT_FOUND', message: 'Requested roles not found' });
    }

    const passwordHash = await this.crypto.hashSecret(params.input.password);
    const cashierPinHash = params.input.cashierPin
      ? await this.crypto.hashSecret(params.input.cashierPin)
      : null;

    const user = await params.db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          fullName: params.input.fullName,
          phone: params.input.phone,
          passwordHash,
          cashierPinHash,
          roles: { create: roleRows.map((r) => ({ roleId: r.id })) },
          branches: { create: params.input.branchIds.map((branchId) => ({ branchId })) },
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          isActive: true,
          mfaEnabled: true,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'USER.CREATED',
          entityType: 'User',
          entityId: created.id,
          metadata: { email, roleCodes: params.input.roleCodes },
        },
      });
      return created;
    });

    return serializeSafeJson(user);
  }

  async setUserActiveStatus(params: {
    db: TenantPrismaClient;
    targetUserId: string;
    isActive: boolean;
    actorUserId: string;
  }) {
    if (params.targetUserId === params.actorUserId && !params.isActive) {
      throw new BadRequestException({
        code: 'CANNOT_DEACTIVATE_SELF',
        message: 'You cannot deactivate your own active account',
      });
    }
    const updated = await params.db.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: params.targetUserId },
        data: { isActive: params.isActive },
        select: { id: true, email: true, fullName: true, isActive: true },
      });
      if (!params.isActive) {
        // Immediately revoke all active sessions on deactivation
        await tx.session.updateMany({
          where: { userId: params.targetUserId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: params.isActive ? 'USER.ACTIVATED' : 'USER.DEACTIVATED_SESSIONS_REVOKED',
          entityType: 'User',
          entityId: params.targetUserId,
        },
      });
      return user;
    });
    return serializeSafeJson(updated);
  }

  async enrollMfa(db: TenantPrismaClient, userId: string, businessName: string) {
    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });

    const secret = this.crypto.generateTotpSecret();
    const totpSecretEnc = this.crypto.encryptAtRest(secret);
    await db.user.update({
      where: { id: user.id },
      data: { totpSecretEnc, mfaEnabled: false },
    });

    const issuer = encodeURIComponent(`Nexora POS (${businessName})`);
    const account = encodeURIComponent(user.email);
    const otpauthUri = `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&digits=6&period=30`;

    return {
      secret,
      otpauthUri,
      note: 'Scan this URI in an authenticator app and submit a 6-digit code to confirm MFA activation.',
    };
  }

  async confirmMfa(db: TenantPrismaClient, userId: string, sessionId: string, code: string) {
    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user || !user.totpSecretEnc) {
      throw new BadRequestException({
        code: 'MFA_NOT_INITIATED',
        message: 'Start MFA enrolment before confirming',
      });
    }
    const secret = this.crypto.decryptAtRest(user.totpSecretEnc);
    if (!this.crypto.verifyTotp(secret, code)) {
      throw new BadRequestException({
        code: 'INVALID_MFA_CODE',
        message: 'Invalid 6-digit authenticator code',
      });
    }
    await db.$transaction([
      db.user.update({ where: { id: user.id }, data: { mfaEnabled: true } }),
      db.session.update({ where: { id: sessionId }, data: { mfaVerified: true } }),
      db.auditEvent.create({
        data: {
          actorUserId: user.id,
          action: 'AUTH.MFA_ENROLLED',
          entityType: 'User',
          entityId: user.id,
        },
      }),
    ]);
    return { mfaEnabled: true };
  }

  async listAuditLogs(db: TenantPrismaClient, page: number, pageSize: number) {
    const [total, items] = await Promise.all([
      db.auditEvent.count(),
      db.auditEvent.findMany({
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          actorUser: { select: { email: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return serializeSafeJson({
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  }

  async updateRolePermissions(params: {
    db: TenantPrismaClient;
    roleId: string;
    input: UpdateRolePermissionsInput;
    actorUserId: string;
  }) {
    const allowlist = new Set<string>(TENANT_COMMERCIAL_PERMISSION_CODES);
    const invalid = params.input.permissions.find((p) => !allowlist.has(p));
    if (invalid) {
      throw new BadRequestException({
        code: 'INVALID_PERMISSION_CODE',
        message: `Permission "${invalid}" is not a valid tenant permission`,
      });
    }
    const role = await params.db.role.findUnique({ where: { id: params.roleId } });
    if (!role) {
      throw new NotFoundException({ code: 'ROLE_NOT_FOUND', message: 'Role not found' });
    }
    if (role.code === 'BUSINESS_OWNER') {
      throw new BadRequestException({
        code: 'OWNER_ROLE_IMMUTABLE',
        message: 'Business Owner baseline permissions cannot be stripped',
      });
    }
    const uniquePerms = Array.from(new Set(params.input.permissions));
    const updated = await params.db.role.update({
      where: { id: role.id },
      data: { permissions: uniquePerms },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'ROLE.PERMISSIONS_UPDATED',
        entityType: 'Role',
        entityId: role.id,
        metadata: { roleCode: role.code, permissionCount: uniquePerms.length },
      },
    });
    return serializeSafeJson(updated);
  }

  async listUserSessions(db: TenantPrismaClient, userId: string, currentSessionId: string) {
    const sessions = await db.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        mfaVerified: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    return serializeSafeJson(
      sessions.map((s) => ({ ...s, isCurrent: s.id === currentSessionId })),
    );
  }

  async revokeUserSession(params: {
    db: TenantPrismaClient;
    userId: string;
    sessionId: string;
  }) {
    const session = await params.db.session.findUnique({ where: { id: params.sessionId } });
    if (!session || session.userId !== params.userId) {
      throw new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Active session not found' });
    }
    await params.db.$transaction([
      params.db.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      }),
      params.db.auditEvent.create({
        data: {
          actorUserId: params.userId,
          action: 'AUTH.SESSION_REVOKED',
          entityType: 'Session',
          entityId: session.id,
        },
      }),
    ]);
    return { revoked: true };
  }

  async changeOwnPassword(params: {
    db: TenantPrismaClient;
    userId: string;
    currentSessionId: string;
    input: ChangePasswordInput;
  }) {
    const user = await params.db.user.findUnique({ where: { id: params.userId } });
    if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });

    const valid = await this.crypto.verifySecret(user.passwordHash, params.input.currentPassword);
    if (!valid) {
      throw new BadRequestException({
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect',
      });
    }
    const nextHash = await this.crypto.hashSecret(params.input.newPassword);
    await params.db.$transaction([
      params.db.user.update({ where: { id: user.id }, data: { passwordHash: nextHash } }),
      params.db.session.updateMany({
        where: { userId: user.id, id: { not: params.currentSessionId }, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      params.db.auditEvent.create({
        data: {
          actorUserId: user.id,
          action: 'AUTH.PASSWORD_CHANGED',
          entityType: 'User',
          entityId: user.id,
        },
      }),
    ]);
    return { updated: true };
  }

  async adminResetUserPassword(params: {
    db: TenantPrismaClient;
    targetUserId: string;
    input: AdminResetPasswordInput;
    actorUserId: string;
  }) {
    const user = await params.db.user.findUnique({ where: { id: params.targetUserId } });
    if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });

    const nextHash = await this.crypto.hashSecret(params.input.newPassword);
    await params.db.$transaction([
      params.db.user.update({
        where: { id: user.id },
        data: { passwordHash: nextHash, failedAttempts: 0, lockedUntil: null },
      }),
      params.db.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      params.db.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'USER.PASSWORD_RESET_BY_ADMIN',
          entityType: 'User',
          entityId: user.id,
        },
      }),
    ]);
    return { reset: true };
  }
}
