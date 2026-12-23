import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DEFAULT_ROLE_PERMISSIONS, requiresMfa, type RoleCode } from '@nexora/permissions';
import { CryptoService } from '../crypto/crypto.service';
import {
  IS_CONTROL_PLANE_KEY,
  IS_PUBLIC_KEY,
} from '../decorators/auth.decorators';
import { ControlPrismaService } from '../prisma/control-prisma.service';
import type { TenantScopedRequest } from './tenant-resolution.guard';

export const SESSION_COOKIE_NAME = 'nexora_session';
export const ADMIN_SESSION_COOKIE_NAME = 'nexora_admin_session';
export const CSRF_COOKIE_NAME = 'nexora_csrf';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly controlDb: ControlPrismaService,
    private readonly crypto: CryptoService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<TenantScopedRequest>();
    const isControlPlane = this.reflector.getAllAndOverride<boolean>(IS_CONTROL_PLANE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // Enforce double-submit CSRF validation on every authenticated state-changing call
    if (MUTATING_METHODS.has(req.method.toUpperCase())) {
      const csrfCookie = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
      const csrfHeader = req.headers['x-csrf-token'] as string | undefined;
      if (!csrfCookie || !csrfHeader || !this.crypto.constantTimeEquals(csrfCookie, csrfHeader)) {
        throw new ForbiddenException({
          code: 'CSRF_VALIDATION_FAILED',
          message: 'Invalid or missing CSRF token',
        });
      }
    }

    if (isControlPlane) {
      return this.validateControlPlaneSession(req);
    }

    return this.validateTenantSession(req);
  }

  private async validateControlPlaneSession(req: TenantScopedRequest): Promise<boolean> {
    const rawToken = req.cookies?.[ADMIN_SESSION_COOKIE_NAME] as string | undefined;
    if (!rawToken) {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Admin login required' });
    }
    const tokenHash = this.crypto.sha256Hex(rawToken);
    const session = await this.controlDb.adminSession.findUnique({
      where: { tokenHash },
      include: { adminUser: true },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= Date.now() ||
      !session.adminUser.isActive
    ) {
      throw new UnauthorizedException({ code: 'SESSION_INVALID', message: 'Session expired or revoked' });
    }

    if (session.adminUser.mfaEnabled && !session.mfaVerified) {
      throw new ForbiddenException({ code: 'MFA_REQUIRED', message: 'MFA verification required' });
    }

    const roleCode = session.adminUser.role as RoleCode;
    const permissions = [...(DEFAULT_ROLE_PERMISSIONS[roleCode] ?? [])];

    req.user = {
      id: session.adminUser.id,
      email: session.adminUser.email,
      fullName: session.adminUser.fullName,
      roles: [roleCode],
      permissions,
      branchIds: [],
      mfaVerified: session.mfaVerified,
      sessionId: session.id,
      tenantId: 'CONTROL_PLANE',
    };
    return true;
  }

  private async validateTenantSession(req: TenantScopedRequest): Promise<boolean> {
    if (!req.tenant || !req.tenantDb) {
      throw new ForbiddenException({ code: 'TENANT_MISSING', message: 'Tenant context unavailable' });
    }

    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!rawToken) {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Authentication required' });
    }

    const tokenHash = this.crypto.sha256Hex(rawToken);
    const session = await req.tenantDb.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            roles: { include: { role: true } },
            branches: true,
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= Date.now() ||
      !session.user.isActive
    ) {
      throw new UnauthorizedException({ code: 'SESSION_INVALID', message: 'Session expired or revoked' });
    }

    // CRITICAL CROSS-TENANT REPLAY PROTECTION
    if (session.tenantId !== req.tenant.tenantId) {
      await req.tenantDb.auditEvent.create({
        data: {
          actorUserId: session.userId,
          action: 'SECURITY.CROSS_TENANT_SESSION_REJECTED',
          entityType: 'Session',
          entityId: session.id,
          metadata: {
            expectedTenantId: req.tenant.tenantId,
            sessionTenantId: session.tenantId,
          },
          ipAddress: req.ip,
        },
      });
      throw new ForbiddenException({
        code: 'CROSS_TENANT_ACCESS_DENIED',
        message: 'Session is not authorised for this workspace',
      });
    }

    const roles = session.user.roles.map((ur) => ur.role.code);
    const permissions = Array.from(
      new Set(session.user.roles.flatMap((ur) => ur.role.permissions)),
    );
    const branchIds = session.user.branches.map((ub) => ub.branchId);

    if (session.user.mfaEnabled && requiresMfa(roles) && !session.mfaVerified) {
      throw new ForbiddenException({
        code: 'MFA_REQUIRED',
        message: 'Multi-factor authentication verification required',
      });
    }

    req.user = {
      id: session.user.id,
      email: session.user.email,
      fullName: session.user.fullName,
      roles,
      permissions,
      branchIds,
      mfaVerified: session.mfaVerified,
      sessionId: session.id,
      tenantId: req.tenant.tenantId,
    };
    return true;
  }
}
