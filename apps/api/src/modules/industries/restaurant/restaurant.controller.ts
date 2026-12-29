import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { KitchenStation } from '@nexora/db-tenant';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import {
  addRestaurantOrderItemsSchema,
  createReservationSchema,
  createRestaurantOrderSchema,
  dispatchKotSchema,
  managerApprovalSchema,
  mergeRestaurantOrdersSchema,
  positiveDecimalStringSchema,
  splitRestaurantBillSchema,
  transferTableSchema,
  updateKotStatusSchema,
  updateReservationStatusSchema,
  updateRestaurantFulfillmentSchema,
  uuidSchema,
  type AddRestaurantOrderItemsInput,
  type CreateReservationInput,
  type CreateRestaurantOrderInput,
  type DispatchKotInput,
  type ManagerApprovalInput,
  type MergeRestaurantOrdersInput,
  type UpdateKotStatusInput,
  type UpdateReservationStatusInput,
  type UpdateRestaurantFulfillmentInput,
} from '@nexora/validation';
import { z } from 'zod';
import {
  CurrentTenant,
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { RestaurantService } from './restaurant.service';

const wastageSchema = z
  .object({
    branchId: uuidSchema,
    warehouseId: uuidSchema,
    variantId: uuidSchema,
    quantityDecimal: positiveDecimalStringSchema,
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

@ApiTags('Product 01 — Restaurant POS')
@Controller('restaurant')
@RequireModules('restaurant.tables')
export class RestaurantController {
  constructor(private readonly restaurantService: RestaurantService) {}

  @Get('floor-plan')
  @RequirePermissions(PERMISSIONS.RESTAURANT_TABLE_READ)
  floorPlan(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId: string,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return this.restaurantService.getFloorPlan(req.tenantDb!, branchId);
  }

  @Post('orders')
  @RequirePermissions(PERMISSIONS.RESTAURANT_ORDER_WRITE)
  createOrder(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createRestaurantOrderSchema)) body: CreateRestaurantOrderInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.restaurantService.createOrder({
      db: req.tenantDb!,
      tenant,
      user,
      input: body,
    });
  }

  @Post('orders/:orderId/items')
  @RequirePermissions(PERMISSIONS.RESTAURANT_ORDER_WRITE)
  addItems(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(addRestaurantOrderItemsSchema))
    body: AddRestaurantOrderItemsInput,
  ) {
    return this.restaurantService.addOrderItems({
      db: req.tenantDb!,
      orderId,
      user,
      input: body,
    });
  }

  @Post('orders/:orderId/transfer-table')
  @RequirePermissions(PERMISSIONS.RESTAURANT_TABLE_MANAGE)
  transferTable(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(transferTableSchema))
    body: { targetTableId: string; expectedVersion: number },
  ) {
    return this.restaurantService.transferTable({
      db: req.tenantDb!,
      tenant,
      orderId,
      targetTableId: body.targetTableId,
      expectedVersion: body.expectedVersion,
      actorUserId: user.id,
    });
  }

  @Post('orders/:orderId/kot')
  @RequireModules('restaurant.kot')
  @RequirePermissions(PERMISSIONS.RESTAURANT_KOT_SEND)
  dispatchKot(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId') orderId: string,
    @Query('warehouseId') warehouseId: string | undefined,
    @Body(new ZodValidationPipe(dispatchKotSchema)) body: DispatchKotInput,
  ) {
    return this.restaurantService.dispatchKot({
      db: req.tenantDb!,
      tenant,
      orderId,
      warehouseId,
      user,
      input: body,
    });
  }

  @Post('orders/:orderId/split-preview')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  splitPreview(
    @Req() req: TenantScopedRequest,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(splitRestaurantBillSchema))
    body: z.infer<typeof splitRestaurantBillSchema>,
  ) {
    return this.restaurantService.previewBillSplit({
      db: req.tenantDb!,
      orderId,
      mode: body.mode,
      partCount: body.partCount,
      itemSplits: body.itemSplits,
    });
  }

  @Get('kds')
  @RequireModules('restaurant.kds')
  @RequirePermissions(PERMISSIONS.RESTAURANT_KDS_UPDATE)
  kdsQueue(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId: string,
    @Query('station') station?: KitchenStation,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return this.restaurantService.listKdsQueue(req.tenantDb!, branchId, station);
  }

  @Patch('kds/:ticketId/status')
  @RequireModules('restaurant.kds')
  @RequirePermissions(PERMISSIONS.RESTAURANT_KDS_UPDATE)
  updateKotStatus(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('ticketId') ticketId: string,
    @Body(new ZodValidationPipe(updateKotStatusSchema)) body: UpdateKotStatusInput,
  ) {
    return this.restaurantService.updateKotStatus({
      db: req.tenantDb!,
      tenant,
      ticketId,
      user,
      input: body,
    });
  }

  @Get('recipes')
  @RequireModules('restaurant.recipes')
  @RequirePermissions(PERMISSIONS.RESTAURANT_RECIPE_MANAGE)
  recipes(@Req() req: TenantScopedRequest) {
    return this.restaurantService.listRecipes(req.tenantDb!);
  }

  @Post('wastage')
  @RequireModules('restaurant.recipes')
  @RequirePermissions(PERMISSIONS.RESTAURANT_WASTAGE_WRITE)
  recordWastage(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(wastageSchema)) body: z.infer<typeof wastageSchema>,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.restaurantService.recordWastage({
      db: req.tenantDb!,
      branchId: body.branchId,
      warehouseId: body.warehouseId,
      variantId: body.variantId,
      quantityDecimal: body.quantityDecimal,
      reason: body.reason,
      actorUserId: user.id,
    });
  }

  @Post('orders/merge')
  @RequirePermissions(PERMISSIONS.RESTAURANT_TABLE_MANAGE)
  mergeOrders(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(mergeRestaurantOrdersSchema)) body: MergeRestaurantOrdersInput,
  ) {
    return this.restaurantService.mergeOrders({
      db: req.tenantDb!,
      tenant,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('reservations')
  @RequirePermissions(PERMISSIONS.RESTAURANT_TABLE_READ)
  listReservations(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId: string,
    @Query('date') date?: string,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return this.restaurantService.listReservations(req.tenantDb!, branchId, date);
  }

  @Post('reservations')
  @RequirePermissions(PERMISSIONS.RESTAURANT_RESERVATION_MANAGE)
  createReservation(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createReservationSchema)) body: CreateReservationInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.restaurantService.createReservation({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch('reservations/:reservationId/status')
  @RequirePermissions(PERMISSIONS.RESTAURANT_RESERVATION_MANAGE)
  updateReservationStatus(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('reservationId') reservationId: string,
    @Body(new ZodValidationPipe(updateReservationStatusSchema)) body: UpdateReservationStatusInput,
  ) {
    return this.restaurantService.updateReservationStatus({
      db: req.tenantDb!,
      reservationId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('manager-approval')
  @RequirePermissions(PERMISSIONS.RESTAURANT_ORDER_WRITE)
  managerApproval(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId: string,
    @Body(new ZodValidationPipe(managerApprovalSchema)) body: ManagerApprovalInput,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return this.restaurantService.verifyManagerApproval({
      db: req.tenantDb!,
      branchId,
      input: body,
      requestedByUserId: user.id,
    });
  }

  @Get('reports/waiter-performance')
  @RequirePermissions(PERMISSIONS.RESTAURANT_REPORTS_READ)
  waiterPerformance(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return this.restaurantService.getWaiterPerformanceReport(req.tenantDb!, branchId, from, to);
  }

  @Get('reports/table-turnover')
  @RequirePermissions(PERMISSIONS.RESTAURANT_REPORTS_READ)
  tableTurnover(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return this.restaurantService.getTableTurnoverReport(req.tenantDb!, branchId, from, to);
  }

  @Get('orders/channels')
  @RequirePermissions(PERMISSIONS.RESTAURANT_ORDER_WRITE)
  listChannelOrders(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId: string,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return this.restaurantService.listChannelOrders(req.tenantDb!, branchId);
  }

  @Patch('orders/:orderId/fulfillment')
  @RequirePermissions(PERMISSIONS.RESTAURANT_ORDER_WRITE)
  updateFulfillment(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(updateRestaurantFulfillmentSchema))
    body: UpdateRestaurantFulfillmentInput,
  ) {
    return this.restaurantService.updateOrderFulfillment({
      db: req.tenantDb!,
      orderId,
      fulfillmentStatus: body.fulfillmentStatus,
      deliveryAddress: body.deliveryAddress,
      customerContact: body.customerContact,
      actorUserId: user.id,
    });
  }

  @Get('reports/kitchen-prep-time')
  @RequirePermissions(PERMISSIONS.RESTAURANT_REPORTS_READ)
  kitchenPrepTime(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return this.restaurantService.getKitchenPrepTimeReport(req.tenantDb!, branchId, from, to);
  }
}
