import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  bakeryPlanRequestSchema,
  createCustomCakeOrderSchema,
  executeProductionBatchSchema,
  updateCustomCakeOrderSchema,
  type BakeryPlanRequestInput,
  type CreateCustomCakeOrderInput,
  type ExecuteProductionBatchInput,
  type UpdateCustomCakeOrderInput,
} from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { BakeryService } from './bakery.service';

@ApiTags('Product 08 — Bakery POS (Production Batches, BOM Yield & Custom Cakes)')
@Controller('bakery')
@RequireModules('bakery.production')
export class BakeryController {
  constructor(private readonly bakeryService: BakeryService) {}

  @Get('batches')
  @RequirePermissions(PERMISSIONS.BAKERY_PRODUCTION_MANAGE)
  listBatches(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.bakeryService.listProductionBatches(req.tenantDb!, branchId);
  }

  @Post('batches/execute')
  @RequirePermissions(PERMISSIONS.BAKERY_PRODUCTION_MANAGE)
  executeBatch(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(executeProductionBatchSchema)) body: ExecuteProductionBatchInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.bakeryService.executeProductionBatch({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('cakes')
  @RequireModules('bakery.custom_orders')
  @RequirePermissions(PERMISSIONS.BAKERY_PRODUCTION_MANAGE)
  listCakes(
    @Req() req: TenantScopedRequest,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    return this.bakeryService.listCustomCakeOrders(req.tenantDb!, branchId, status);
  }

  @Post('cakes')
  @RequireModules('bakery.custom_orders')
  @RequirePermissions(PERMISSIONS.BAKERY_PRODUCTION_MANAGE)
  createCake(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCustomCakeOrderSchema)) body: CreateCustomCakeOrderInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.bakeryService.createCustomCakeOrder({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch('cakes/:orderId')
  @RequireModules('bakery.custom_orders')
  @RequirePermissions(PERMISSIONS.BAKERY_PRODUCTION_MANAGE)
  updateCake(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(updateCustomCakeOrderSchema)) body: UpdateCustomCakeOrderInput,
  ) {
    return this.bakeryService.updateCustomCakeOrder({
      db: req.tenantDb!,
      orderId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('planner/calculate')
  @RequirePermissions(PERMISSIONS.BAKERY_PRODUCTION_MANAGE)
  planProduction(
    @Req() req: TenantScopedRequest,
    @Body(new ZodValidationPipe(bakeryPlanRequestSchema)) body: BakeryPlanRequestInput,
  ) {
    return this.bakeryService.planProductionRequirements(req.tenantDb!, body);
  }

  @Get('leftovers')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  listLeftovers(@Req() req: TenantScopedRequest, @Query('warehouseId') warehouseId?: string) {
    return this.bakeryService.listLeftoverAndExpiringStock(req.tenantDb!, warehouseId);
  }

  @Get('reports/summary')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  getSummary(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.bakeryService.getBakeryReports(req.tenantDb!, branchId);
  }
}
