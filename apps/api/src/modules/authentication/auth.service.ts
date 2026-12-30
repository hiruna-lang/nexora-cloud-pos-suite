import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { getProductEdition, getVisibleNavigation } from '@nexora/configuration';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { requiresMfa } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import type { LoginInput } from '@nexora/validation';
import { getEnv } from '../../common/config/env';
import { CryptoService } from '../../common/crypto/crypto.service';
import { ControlPrismaService } from '../../common/prisma/control-prisma.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly crypto: CryptoService,
    private readonly controlDb: ControlPrismaService,
  ) {}

  async loginTenantUser(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    input: LoginInput;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<{
    rawSessionToken: string;
    csrfToken: string;
    expiresAt: Date;
    user: {
      id: string;
      email: string;
      fullName: string;
      roles: string[];
      permissions: string[];
      branchIds: string[];
      mfaVerified: boolean;
    };
  }> {
    const env = getEnv();
    const email = params.input.email.toLowerCase();
    const user = await params.db.user.findUnique({
      where: { email },
      include: {
        roles: { include: { role: true } },
        branches: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: 'Account temporarily locked due to repeated failed attempts. Try again later.',
      });
    }

    const passwordValid = await this.crypto.verifySecret(user.passwordHash, params.input.password);
    if (!passwordValid) {
      const nextAttempts = user.failedAttempts + 1;
      const shouldLock = nextAttempts >= env.AUTH_LOGIN_MAX_ATTEMPTS;
      await params.db.user.update({
        where: { id: user.id },
        data: {
          failedAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil: shouldLock
            ? new Date(Date.now() + env.AUTH_LOGIN_LOCKOUT_MINUTES * 60_000)
            : null,
        },
      });
      await params.db.auditEvent.create({
        data: {
          actorUserId: user.id,
          action: 'AUTH.LOGIN_FAILED',
          entityType: 'User',
          entityId: user.id,
          metadata: { locked: shouldLock },
          ipAddress: params.ipAddress,
        },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    let mfaVerified = !user.mfaEnabled;
    if (user.mfaEnabled && user.totpSecretEnc) {
      if (!params.input.mfaCode) {
        throw new ForbiddenException({
          code: 'MFA_CODE_REQUIRED',
          message: 'Enter your 6-digit authenticator code',
        });
      }
      const totpSecret = this.crypto.decryptAtRest(user.totpSecretEnc);
      if (!this.crypto.verifyTotp(totpSecret, params.input.mfaCode)) {
        throw new UnauthorizedException({
          code: 'INVALID_MFA_CODE',
          message: 'Invalid authenticator code',
        });
      }
      mfaVerified = true;
    }

    const rawSessionToken = this.crypto.generateOpaqueToken(32);
    const csrfToken = this.crypto.generateOpaqueToken(24);
    const tokenHash = this.crypto.sha256Hex(rawSessionToken);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 60 * 60 * 1000);

    await params.db.$transaction([
      params.db.user.update({
        where: { id: user.id },
        data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
      }),
      params.db.session.create({
        data: {
          userId: user.id,
          tenantId: params.tenant.tenantId,
          tokenHash,
          mfaVerified,
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
          expiresAt,
        },
      }),
      params.db.auditEvent.create({
        data: {
          actorUserId: user.id,
          action: 'AUTH.LOGIN_SUCCESS',
          entityType: 'User',
          entityId: user.id,
          ipAddress: params.ipAddress,
        },
      }),
    ]);

    const roles = user.roles.map((r) => r.role.code);
    const permissions = Array.from(new Set(user.roles.flatMap((r) => r.role.permissions)));
    const branchIds = user.branches.map((b) => b.branchId);

    return {
      rawSessionToken,
      csrfToken,
      expiresAt,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        roles,
        permissions,
        branchIds,
        mfaVerified,
      },
    };
  }

  async loginControlPlaneAdmin(params: {
    input: LoginInput;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const env = getEnv();
    const email = params.input.email.toLowerCase();
    const admin = await this.controlDb.adminUser.findUnique({ where: { email } });
    if (!admin || !admin.isActive) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid administrator credentials',
      });
    }
    if (admin.lockedUntil && admin.lockedUntil.getTime() > Date.now()) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: 'Administrator account temporarily locked',
      });
    }

    const ok = await this.crypto.verifySecret(admin.passwordHash, params.input.password);
    if (!ok) {
      const nextAttempts = admin.failedAttempts + 1;
      const shouldLock = nextAttempts >= env.AUTH_LOGIN_MAX_ATTEMPTS;
      await this.controlDb.adminUser.update({
        where: { id: admin.id },
        data: {
          failedAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil: shouldLock
            ? new Date(Date.now() + env.AUTH_LOGIN_LOCKOUT_MINUTES * 60_000)
            : null,
        },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid administrator credentials',
      });
    }

    let mfaVerified = !admin.mfaEnabled;
    if (admin.mfaEnabled && admin.totpSecretEnc) {
      if (!params.input.mfaCode) {
        throw new ForbiddenException({ code: 'MFA_CODE_REQUIRED', message: 'MFA code required' });
      }
      const secret = this.crypto.decryptAtRest(admin.totpSecretEnc);
      if (!this.crypto.verifyTotp(secret, params.input.mfaCode)) {
        throw new UnauthorizedException({ code: 'INVALID_MFA_CODE', message: 'Invalid MFA code' });
      }
      mfaVerified = true;
    }

    const rawSessionToken = this.crypto.generateOpaqueToken(32);
    const csrfToken = this.crypto.generateOpaqueToken(24);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 60 * 60 * 1000);

    await this.controlDb.$transaction([
      this.controlDb.adminUser.update({
        where: { id: admin.id },
        data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
      }),
      this.controlDb.adminSession.create({
        data: {
          adminUserId: admin.id,
          tokenHash: this.crypto.sha256Hex(rawSessionToken),
          mfaVerified,
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
          expiresAt,
        },
      }),
      this.controlDb.adminAuditLog.create({
        data: {
          adminUserId: admin.id,
          action: 'ADMIN_AUTH.LOGIN_SUCCESS',
          entityType: 'AdminUser',
          entityId: admin.id,
          ipAddress: params.ipAddress,
        },
      }),
    ]);

    return {
      rawSessionToken,
      csrfToken,
      expiresAt,
      admin: {
        id: admin.id,
        email: admin.email,
        fullName: admin.fullName,
        role: admin.role,
        mfaEnabled: admin.mfaEnabled,
      },
    };
  }

  async unlockCashierByPin(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    terminalId: string;
    pin: string;
    actorUserId: string;
  }) {
    const terminal = await params.db.terminal.findUnique({ where: { id: params.terminalId } });
    if (!terminal || !terminal.isActive) {
      throw new ForbiddenException({ code: 'TERMINAL_INVALID', message: 'Terminal not active' });
    }

    const branchUsers = await params.db.user.findMany({
      where: {
        isActive: true,
        cashierPinHash: { not: null },
        branches: { some: { branchId: terminal.branchId } },
      },
      include: { roles: { include: { role: true } } },
    });

    for (const candidate of branchUsers) {
      if (candidate.cashierPinHash) {
        const match = await this.crypto.verifySecret(candidate.cashierPinHash, params.pin);
        if (match) {
          await params.db.auditEvent.create({
            data: {
              actorUserId: candidate.id,
              action: 'AUTH.CASHIER_PIN_UNLOCK',
              entityType: 'Terminal',
              entityId: terminal.id,
              metadata: { previousUserId: params.actorUserId },
            },
          });
          return {
            cashierId: candidate.id,
            fullName: candidate.fullName,
            roles: candidate.roles.map((r) => r.role.code),
          };
        }
      }
    }

    throw new UnauthorizedException({ code: 'INVALID_PIN', message: 'Invalid cashier PIN' });
  }

  async launchBasePosFromAdminToken(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    launchToken: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const payload = this.crypto.consumeAdminPosLaunchToken(params.launchToken);
    if (!payload) {
      throw new UnauthorizedException({
        code: 'INVALID_LAUNCH_TOKEN',
        message: 'Launch link has expired or already been used. Open the POS again from Super Admin.',
      });
    }
    if (payload.editionCode !== params.tenant.productEditionCode) {
      throw new ForbiddenException({
        code: 'LAUNCH_EDITION_MISMATCH',
        message: 'Launch token does not match the requested POS edition.',
      });
    }

    const user =
      (await params.db.user.findUnique({
        where: { email: payload.adminEmail },
        include: { roles: { include: { role: true } }, branches: true },
      })) ??
      (await params.db.user.findFirst({
        where: {
          isActive: true,
          roles: { some: { role: { code: 'BUSINESS_OWNER' } } },
        },
        include: { roles: { include: { role: true } }, branches: true },
      }));

    if (!user || !user.isActive) {
      throw new UnauthorizedException({
        code: 'NO_ACTIVE_TENANT_OWNER',
        message: 'No active workspace owner account found for this environment.',
      });
    }

    const env = getEnv();
    const rawSessionToken = this.crypto.generateOpaqueToken(32);
    const csrfToken = this.crypto.generateOpaqueToken(24);
    const tokenHash = this.crypto.sha256Hex(rawSessionToken);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 60 * 60 * 1000);

    await params.db.$transaction([
      params.db.session.create({
        data: {
          userId: user.id,
          tenantId: params.tenant.tenantId,
          tokenHash,
          mfaVerified: true,
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
          expiresAt,
        },
      }),
      params.db.auditEvent.create({
        data: {
          actorUserId: user.id,
          action: 'AUTH.ADMIN_BASE_POS_LAUNCH',
          entityType: 'ProductEdition',
          entityId: payload.editionCode,
          metadata: { adminUserId: payload.adminUserId, profile: payload.profile },
          ipAddress: params.ipAddress,
        },
      }),
    ]);

    const roles = user.roles.map((r) => r.role.code);
    const permissions = Array.from(new Set(user.roles.flatMap((r) => r.role.permissions)));
    const branchIds = user.branches.map((b) => b.branchId);

    return {
      rawSessionToken,
      csrfToken,
      expiresAt,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        roles,
        permissions,
        branchIds,
        mfaVerified: true,
      },
    };
  }

  buildSessionBootstrap(user: AuthenticatedUser, tenant: TenantContext) {
    const edition = getProductEdition(tenant.productEditionCode);
    const navigation = getVisibleNavigation(
      tenant.productEditionCode,
      tenant.enabledModules,
      user.permissions,
    );

    return {
      user,
      tenant: {
        tenantId: tenant.tenantId,
        subdomain: tenant.subdomain,
        businessName: tenant.businessName,
        environment: tenant.environment,
        productEditionCode: tenant.productEditionCode,
        productName: edition.name,
        enabledModules: tenant.enabledModules,
        currencyCode: tenant.currencyCode,
        timezone: tenant.timezone,
        isDemo: tenant.isDemo,
        terminology: edition.terminology,
      },
      mfaRecommendedOrRequired: requiresMfa(user.roles),
      navigation,
    };
  }
}
