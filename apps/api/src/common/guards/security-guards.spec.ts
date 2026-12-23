import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, ROLE_CODES } from '@nexora/permissions';
import { CryptoService } from '../crypto/crypto.service';
import {
  assertUserBranchAccess,
  PermissionAndEntitlementGuard,
} from './permission-entitlement.guard';
import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SessionAuthGuard,
} from './session-auth.guard';

function mockHttpContext(request: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('Security Isolation, CSRF, RBAC & Entitlement Guards', () => {
  const crypto = new CryptoService();

  it('blocks cross-tenant session replay even when session token is cryptographically valid', async () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(false),
    } as unknown as Reflector;

    const rawToken = crypto.generateOpaqueToken(32);
    const auditCreate = jest.fn().mockResolvedValue({});
    const mockTenantDb = {
      session: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'sess-1',
          userId: 'user-1',
          tenantId: 'tenant-A', // Session belongs to Tenant A
          revokedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          mfaVerified: true,
          user: { isActive: true, mfaEnabled: false, roles: [], branches: [] },
        }),
      },
      auditEvent: { create: auditCreate },
    };

    const guard = new SessionAuthGuard(reflector, {} as never, crypto);
    const ctx = mockHttpContext({
      method: 'GET',
      cookies: { [SESSION_COOKIE_NAME]: rawToken },
      headers: {},
      ip: '127.0.0.1',
      tenant: { tenantId: 'tenant-B' }, // Request routed to Tenant B!
      tenantDb: mockTenantDb,
    });

    await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'SECURITY.CROSS_TENANT_SESSION_REJECTED',
        }),
      }),
    );
  });

  it('rejects mutating POST requests with missing or mismatched CSRF token', async () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const guard = new SessionAuthGuard(reflector, {} as never, crypto);
    const ctx = mockHttpContext({
      method: 'POST',
      cookies: { [CSRF_COOKIE_NAME]: 'valid-csrf-token' },
      headers: { 'x-csrf-token': 'tampered-token' },
      tenant: { tenantId: 'tenant-A' },
      tenantDb: {},
    });

    await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
  });

  it('enforces backend feature entitlements and RBAC permissions independently of UI', () => {
    const reflector = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(false) // IS_PUBLIC
        .mockReturnValueOnce(false) // IS_CONTROL_PLANE
        .mockReturnValueOnce(['restaurant.kds']) // REQUIRED_MODULES
        .mockReturnValueOnce([PERMISSIONS.RESTAURANT_KDS_UPDATE]), // REQUIRED_PERMISSIONS
    } as unknown as Reflector;

    const guard = new PermissionAndEntitlementGuard(reflector);
    const retailTenantCtx = mockHttpContext({
      tenant: { enabledModules: ['core.pos', 'core.catalogue'] }, // Retail tenant lacks restaurant.kds!
      user: { permissions: DEFAULT_ROLE_PERMISSIONS[ROLE_CODES.BUSINESS_OWNER] },
    });

    expect(() => guard.canActivate(retailTenantCtx)).toThrow(ForbiddenException);
  });

  it('blocks unauthorized branch access across branches', () => {
    expect(() => assertUserBranchAccess(['branch-1'], 'branch-1')).not.toThrow();
    expect(() => assertUserBranchAccess(['branch-1'], 'branch-2')).toThrow(ForbiddenException);
  });
});
