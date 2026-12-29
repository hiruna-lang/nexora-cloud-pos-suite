import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import {
  checkoutSaleSchema,
  paginationQuerySchema,
  quoteSaleSchema,
  type CheckoutSaleInput,
  type QuoteSaleInput,
} from '@nexora/validation';
import {
  CurrentTenant,
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { SalesService } from './sales.service';

@ApiTags('Sales & POS Checkout')
@Controller('sales')
@RequireModules('core.pos')
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Post('checkout')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  checkout(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(checkoutSaleSchema)) body: CheckoutSaleInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.salesService.checkout({
      db: req.tenantDb!,
      tenant,
      user,
      input: body,
    });
  }

  @Post('quote')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  quote(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(quoteSaleSchema)) body: QuoteSaleInput,
  ) {
    return this.salesService.quote({ db: req.tenantDb!, user, input: body });
  }

  @Get()
  @RequirePermissions(PERMISSIONS.SALES_READ)
  list(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId?: string,
    @Query('status') status?: 'HELD' | 'COMPLETED' | 'PARTIALLY_RETURNED' | 'FULLY_RETURNED',
    @Query(new ZodValidationPipe(paginationQuerySchema))
    pagination?: { page: number; pageSize: number },
  ) {
    return this.salesService.listSales({
      db: req.tenantDb!,
      branchIds: branchId ? [branchId] : user.branchIds,
      status,
      page: pagination?.page ?? 1,
      pageSize: pagination?.pageSize ?? 25,
    });
  }

  @Get(':saleId/receipt')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  receipt(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('saleId') saleId: string,
    @Query('width') width?: string,
    @Query('reprint') reprint?: string,
  ) {
    return this.salesService.getReceiptHtml({
      db: req.tenantDb!,
      tenant,
      saleId,
      width: width === '58mm' ? '58mm' : '80mm',
      isReprint: reprint === 'true',
      actorUserId: user.id,
    });
  }
}
