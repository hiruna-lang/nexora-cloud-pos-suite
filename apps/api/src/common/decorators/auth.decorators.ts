import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { PermissionCode } from '@nexora/permissions';
import type { AuthenticatedUser, FeatureModuleCode, TenantContext } from '@nexora/types';
import type { Request } from 'express';

export const IS_PUBLIC_KEY = 'nexora:is_public';
export const IS_CONTROL_PLANE_KEY = 'nexora:is_control_plane';
export const REQUIRED_PERMISSIONS_KEY = 'nexora:required_permissions';
export const REQUIRED_MODULES_KEY = 'nexora:required_modules';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const ControlPlaneRoute = () => SetMetadata(IS_CONTROL_PLANE_KEY, true);
export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);
export const RequireModules = (...modules: FeatureModuleCode[]) =>
  SetMetadata(REQUIRED_MODULES_KEY, modules);

export interface NexoraRequest extends Request {
  tenant?: TenantContext;
  user?: AuthenticatedUser;
}

export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext => {
    const req = ctx.switchToHttp().getRequest<NexoraRequest>();
    if (!req.tenant) {
      throw new Error('TenantContext missing on request');
    }
    return req.tenant;
  },
);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const req = ctx.switchToHttp().getRequest<NexoraRequest>();
    if (!req.user) {
      throw new Error('AuthenticatedUser missing on request');
    }
    return req.user;
  },
);
