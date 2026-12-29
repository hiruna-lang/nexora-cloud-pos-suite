import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  createCafeQueueOrderSchema,
  toggleSoldOutSchema,
  updateCafeQueueStatusSchema,
  type CreateCafeQueueOrderInput,
  type ToggleSoldOutInput,
  type UpdateCafeQueueStatusInput,
} from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { CafeService } from './cafe.service';

@ApiTags('Product 09 — Café & Fast Food POS (Quick Counter Queue, Collection Display & Sold-Out)')
@Controller('cafe')
@RequireModules('cafe.counter_queue')
export class CafeController {
  constructor(private readonly cafeService: CafeService) {}

  @Get('queue')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  listQueue(
    @Req() req: TenantScopedRequest,
    @Query('branchId') branchId?: string,
    @Query('all') all?: string,
  ) {
    return this.cafeService.listQueue(req.tenantDb!, branchId, all !== 'true');
  }

  @Get('queue/public-display')
  @RequirePermissions(PERMISSIONS.BRANCH_READ)
  publicDisplay(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.cafeService.getPublicCollectionDisplay(req.tenantDb!, branchId);
  }

  @Get('menu/availability')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  menuAvailability(@Req() req: TenantScopedRequest) {
    return this.cafeService.listMenuAvailability(req.tenantDb!);
  }

  @Post('queue')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  createQueueOrder(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCafeQueueOrderSchema)) body: CreateCafeQueueOrderInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.cafeService.createQueueOrder({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch('queue/:queueId/status')
  @RequirePermissions(PERMISSIONS.RESTAURANT_KDS_UPDATE)
  updateStatus(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('queueId') queueId: string,
    @Body(new ZodValidationPipe(updateCafeQueueStatusSchema)) body: UpdateCafeQueueStatusInput,
  ) {
    return this.cafeService.updateQueueStatus({
      db: req.tenantDb!,
      queueId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch('menu/:variantId/sold-out')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  toggleSoldOut(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('variantId') variantId: string,
    @Body(new ZodValidationPipe(toggleSoldOutSchema)) body: ToggleSoldOutInput,
  ) {
    return this.cafeService.toggleVariantSoldOut({
      db: req.tenantDb!,
      variantId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('reports/analytics')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  getAnalytics(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.cafeService.getCafeAnalytics(req.tenantDb!, branchId);
  }
}
