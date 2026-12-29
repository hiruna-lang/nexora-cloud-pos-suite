import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { replayOfflineSyncSchema, type ReplayOfflineSyncInput } from '@nexora/validation';
import { z } from 'zod';
import {
  CurrentTenant,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { OfflineSyncService } from './offline-sync.service';

@ApiTags('POS-08 — Restricted Emergency Offline Cash Sync Centre')
@Controller('offline-sync')
export class OfflineSyncController {
  constructor(private readonly offlineSyncService: OfflineSyncService) {}

  @Get('policy')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  policy(@Req() req: TenantScopedRequest, @CurrentTenant() tenant: TenantContext) {
    return this.offlineSyncService.getPolicy(req.tenantDb!, tenant);
  }

  @Get('records')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  listRecords(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    if (branchId) assertUserBranchAccess(user.branchIds, branchId);
    return this.offlineSyncService.listRecords(req.tenantDb!, branchId, status);
  }

  @Post('replay')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  replay(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(replayOfflineSyncSchema)) body: ReplayOfflineSyncInput,
  ) {
    for (const tx of body.transactions) {
      assertUserBranchAccess(user.branchIds, tx.branchId);
    }
    return this.offlineSyncService.replayQueue({
      db: req.tenantDb!,
      tenant,
      user,
      input: body,
    });
  }

  @Post('records/:recordId/discard')
  @RequirePermissions(PERMISSIONS.SETTINGS_UPDATE)
  discard(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('recordId') recordId: string,
    @Body(new ZodValidationPipe(z.object({ reason: z.string().trim().min(4).max(300) }).strict()))
    body: { reason: string },
  ) {
    return this.offlineSyncService.discardConflict({
      db: req.tenantDb!,
      recordId,
      actorUserId: user.id,
      reason: body.reason,
    });
  }
}
