import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasAllPermissions, type PermissionCode } from '@nexora/permissions';
import type { FeatureModuleCode } from '@nexora/types';
import {
  IS_CONTROL_PLANE_KEY,
  IS_PUBLIC_KEY,
  REQUIRED_MODULES_KEY,
  REQUIRED_PERMISSIONS_KEY,
} from '../decorators/auth.decorators';
import type { TenantScopedRequest } from './tenant-resolution.guard';

/**
 * Backend enforcement of BOTH Product Edition Feature Entitlements AND RBAC Permissions.
 * Hiding navigation links in React is never sufficient access control.
 */
@Injectable()
export class PermissionAndEntitlementGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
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

    const requiredModules =
      this.reflector.getAllAndOverride<FeatureModuleCode[]>(REQUIRED_MODULES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    if (!isControlPlane && requiredModules.length > 0) {
      const enabledSet = new Set(req.tenant?.enabledModules ?? []);
      const missingModule = requiredModules.find((mod) => !enabledSet.has(mod));
      if (missingModule) {
        throw new ForbiddenException({
          code: 'MODULE_NOT_ENTITLED',
          message: `Module "${missingModule}" is not enabled for this workspace edition`,
        });
      }
    }

    const requiredPermissions =
      this.reflector.getAllAndOverride<PermissionCode[]>(REQUIRED_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    if (requiredPermissions.length > 0) {
      const granted = req.user?.permissions ?? [];
      if (!hasAllPermissions(granted, requiredPermissions)) {
        throw new ForbiddenException({
          code: 'INSUFFICIENT_PERMISSIONS',
          message: 'You do not have permission to perform this action',
        });
      }
    }

    return true;
  }
}

export function assertUserBranchAccess(branchIds: ReadonlyArray<string>, targetBranchId: string): void {
  if (!branchIds.includes(targetBranchId)) {
    throw new ForbiddenException({
      code: 'BRANCH_ACCESS_DENIED',
      message: 'You are not authorised to access records for this branch',
    });
  }
}
