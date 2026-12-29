import { Body, Controller, Get, Header, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { z } from 'zod';
import {
  CurrentUser,
  CurrentTenant,
  ControlPlaneRoute,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { getEnv } from '../../common/config/env';
import {
  DevicesService,
  deviceFilter,
  registerDevice,
  pairDevice,
  heartbeat,
} from './devices.service';

const branch = z.object({ branchId: z.string().uuid() }).strict();
const search = deviceFilter.extend({ branchId: z.string().uuid() });
const cookie = 'nexora_device';
@Controller('printing/devices')
@RequireModules('core.printing')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}
  @Get()
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  list(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(search)) query: z.infer<typeof search>,
  ) {
    assertUserBranchAccess(user.branchIds, query.branchId);
    return this.devices.list(query, { tenantId: tenant.tenantId, branchId: query.branchId });
  }
  @Post()
  @Header('Cache-Control', 'no-store')
  @RequirePermissions(PERMISSIONS.PRINTER_MANAGE)
  register(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(registerDevice)) input: z.infer<typeof registerDevice>,
  ) {
    assertUserBranchAccess(user.branchIds, input.branchId);
    return this.devices.register(req.tenantDb!, tenant, user.id, input);
  }
  @Post('pair')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  async pair(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(pairDevice)) input: z.infer<typeof pairDevice>,
  ) {
    assertUserBranchAccess(user.branchIds, input.branchId);
    const { id, credential } = await this.devices.pair(
      { tenantId: tenant.tenantId, branchId: input.branchId },
      user.id,
      input.code,
    );
    this.setCredential(res, credential, 30 * 86400000);
    return { id };
  }
  @Post('rotate')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions(PERMISSIONS.PRINTER_MANAGE)
  async rotate(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(branch)) input: z.infer<typeof branch>,
  ) {
    assertUserBranchAccess(user.branchIds, input.branchId);
    const result = await this.devices.rotate(
      { tenantId: tenant.tenantId, branchId: input.branchId },
      user.id,
      req.cookies?.[cookie],
    );
    this.setCredential(res, result.credential, Math.max(0, result.expiresAt - Date.now()));
    return { rotated: true };
  }
  private setCredential(res: Response, credential: string, maxAge: number) {
    const env = getEnv();
    res.cookie(cookie, credential, {
      httpOnly: true,
      sameSite: 'strict',
      secure: env.COOKIE_SECURE || env.NODE_ENV === 'production' || env.NODE_ENV === 'staging',
      path: '/api/v1/printing/devices',
      maxAge,
    });
  }
  @Post('heartbeat')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  ping(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(heartbeat)) input: z.infer<typeof heartbeat>,
  ) {
    assertUserBranchAccess(user.branchIds, input.branchId);
    return this.devices.ping(
      { tenantId: tenant.tenantId, branchId: input.branchId },
      req.cookies?.[cookie],
      input.bridgeVersion,
    );
  }
  @Post(':id/revoke')
  @RequirePermissions(PERMISSIONS.PRINTER_MANAGE)
  revoke(
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(branch)) input: z.infer<typeof branch>,
  ) {
    assertUserBranchAccess(user.branchIds, input.branchId);
    return this.devices.revoke(id, user.id, {
      tenantId: tenant.tenantId,
      branchId: input.branchId,
    });
  }
}
@ControlPlaneRoute()
@Controller('control-plane/devices')
export class AdminDevicesController {
  constructor(private readonly devices: DevicesService) {}
  @Get()
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  list(@Query(new ZodValidationPipe(deviceFilter)) query: z.infer<typeof deviceFilter>) {
    return this.devices.list(query);
  }
  @Post(':id/revoke')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  revoke(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.devices.revoke(id, user.id);
  }
}
