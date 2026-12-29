import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  createStockCountSchema,
  createStockTransferSchema,
  paginationQuerySchema,
  stockAdjustmentSchema,
  type CreateStockCountInput,
  type CreateStockTransferInput,
  type StockAdjustmentInput,
} from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { InventoryService } from './inventory.service';

@ApiTags('Inventory Ledger, Transfers & Counts')
@Controller('inventory')
@RequireModules('core.inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('balances')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  balances(
    @Req() req: TenantScopedRequest,
    @Query('warehouseId') warehouseId?: string,
    @Query('lowStockOnly') lowStockOnly?: string,
    @Query(new ZodValidationPipe(paginationQuerySchema))
    pagination?: { page: number; pageSize: number },
  ) {
    return this.inventoryService.listBalances({
      db: req.tenantDb!,
      warehouseId,
      lowStockOnly: lowStockOnly === 'true',
      page: pagination?.page ?? 1,
      pageSize: pagination?.pageSize ?? 25,
    });
  }

  @Get('movements')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  movements(
    @Req() req: TenantScopedRequest,
    @Query('warehouseId') warehouseId?: string,
    @Query('variantId') variantId?: string,
    @Query(new ZodValidationPipe(paginationQuerySchema))
    pagination?: { page: number; pageSize: number },
  ) {
    return this.inventoryService.listMovements({
      db: req.tenantDb!,
      warehouseId,
      variantId,
      page: pagination?.page ?? 1,
      pageSize: pagination?.pageSize ?? 50,
    });
  }

  @Post('adjustments')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  adjust(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(stockAdjustmentSchema)) body: StockAdjustmentInput,
  ) {
    return this.inventoryService.recordAdjustment({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('transfers')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  transfers(@Req() req: TenantScopedRequest, @CurrentUser() user: AuthenticatedUser) {
    return this.inventoryService.listTransfers(req.tenantDb!, user.branchIds);
  }

  @Post('transfers')
  @RequirePermissions(PERMISSIONS.INVENTORY_TRANSFER)
  dispatchTransfer(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createStockTransferSchema)) body: CreateStockTransferInput,
  ) {
    return this.inventoryService.dispatchTransfer({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('transfers/:transferId/receive')
  @RequirePermissions(PERMISSIONS.INVENTORY_TRANSFER)
  receiveTransfer(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('transferId') transferId: string,
  ) {
    return this.inventoryService.receiveTransfer(req.tenantDb!, transferId, user.id);
  }

  @Get('counts')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  counts(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('warehouseId') warehouseId?: string,
  ) {
    return this.inventoryService.listStockCounts(req.tenantDb!, user.branchIds, warehouseId);
  }

  @Post('counts')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  createCount(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createStockCountSchema)) body: CreateStockCountInput,
  ) {
    return this.inventoryService.createStockCount({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('counts/:countId/approve')
  @RequirePermissions(PERMISSIONS.STOCK_COUNT_APPROVE)
  approveCount(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('countId') countId: string,
  ) {
    return this.inventoryService.approveStockCount(req.tenantDb!, countId, user.id);
  }
}
