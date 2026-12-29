import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  createPurchaseOrderSchema,
  createSupplierSchema,
  paginationQuerySchema,
  receiveGrnSchema,
  recordAccountPaymentSchema,
  type CreatePurchaseOrderInput,
  type CreateSupplierInput,
  type ReceiveGrnInput,
  type RecordAccountPaymentInput,
} from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PurchasingService } from './purchasing.service';

@ApiTags('Purchasing, POs & GRNs')
@Controller('purchasing')
@RequireModules('core.purchasing')
export class PurchasingController {
  constructor(private readonly purchasingService: PurchasingService) {}

  @Get('suppliers')
  @RequirePermissions(PERMISSIONS.PURCHASING_READ)
  suppliers(@Req() req: TenantScopedRequest) {
    return this.purchasingService.listSuppliers(req.tenantDb!);
  }

  @Post('suppliers')
  @RequirePermissions(PERMISSIONS.PURCHASING_WRITE)
  createSupplier(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSupplierSchema)) body: CreateSupplierInput,
  ) {
    return this.purchasingService.createSupplier({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('suppliers/:supplierId/statement')
  @RequirePermissions(PERMISSIONS.PURCHASING_READ)
  supplierStatement(
    @Req() req: TenantScopedRequest,
    @Param('supplierId') supplierId: string,
  ) {
    return this.purchasingService.getSupplierStatement(req.tenantDb!, supplierId);
  }

  @Post('suppliers/:supplierId/payments')
  @RequirePermissions(PERMISSIONS.SUPPLIER_PAYMENT_WRITE)
  recordSupplierPayment(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('supplierId') supplierId: string,
    @Body(new ZodValidationPipe(recordAccountPaymentSchema)) body: RecordAccountPaymentInput,
  ) {
    return this.purchasingService.recordSupplierPayment({
      db: req.tenantDb!,
      supplierId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('orders')
  @RequirePermissions(PERMISSIONS.PURCHASING_READ)
  listOrders(@Req() req: TenantScopedRequest) {
    return this.purchasingService.listPurchaseOrders(req.tenantDb!);
  }

  @Post('orders')
  @RequirePermissions(PERMISSIONS.PURCHASING_WRITE)
  createOrder(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPurchaseOrderSchema)) body: CreatePurchaseOrderInput,
  ) {
    return this.purchasingService.createPurchaseOrder({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('orders/:poId/approve')
  @RequirePermissions(PERMISSIONS.PURCHASING_APPROVE)
  approveOrder(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('poId') poId: string,
  ) {
    return this.purchasingService.approvePurchaseOrder(req.tenantDb!, poId, user.id);
  }

  @Get('grns')
  @RequirePermissions(PERMISSIONS.PURCHASING_READ)
  grns(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(paginationQuerySchema))
    pagination?: { page: number; pageSize: number },
  ) {
    return this.purchasingService.listGoodsReceipts(
      req.tenantDb!,
      user.branchIds,
      pagination?.page ?? 1,
      pagination?.pageSize ?? 25,
    );
  }

  @Post('grns')
  @RequirePermissions(PERMISSIONS.GRN_RECEIVE)
  receiveGrn(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(receiveGrnSchema)) body: ReceiveGrnInput,
  ) {
    return this.purchasingService.receiveGoods({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }
}
