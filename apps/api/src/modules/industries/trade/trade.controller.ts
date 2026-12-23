import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import {
  createProjectAccountSchema,
  createQuotationSchema,
  createSalesOrderSchema,
  createWarrantyRecordSchema,
  dispatchDeliveryNoteSchema,
  invoiceDeliveryNoteSchema,
  recordChequeSchema,
  recordCustomerAdvanceSchema,
  upsertPriceTierSchema,
  uuidSchema,
  type CreateProjectAccountInput,
  type CreateQuotationInput,
  type CreateSalesOrderInput,
  type CreateWarrantyRecordInput,
  type DispatchDeliveryNoteInput,
  type InvoiceDeliveryNoteInput,
  type RecordChequeInput,
  type RecordCustomerAdvanceInput,
  type UpsertPriceTierInput,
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
import { TradeService } from './trade.service';

@ApiTags('Products 05 & 07 — Hardware & Wholesale POS (Quotations, Orders, Deliveries & B2B)')
@Controller('trade')
@RequireModules('hardware.quotations')
export class TradeController {
  constructor(private readonly tradeService: TradeService) {}

  @Get('projects')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  listProjects(@Req() req: TenantScopedRequest, @Query('customerId') customerId?: string) {
    return this.tradeService.listProjectAccounts(req.tenantDb!, customerId);
  }

  @Post('projects')
  @RequirePermissions(PERMISSIONS.CUSTOMER_WRITE)
  createProject(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProjectAccountSchema)) body: CreateProjectAccountInput,
  ) {
    return this.tradeService.createProjectAccount({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('price-tiers')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  listPriceTiers(@Req() req: TenantScopedRequest, @Query('variantId') variantId?: string) {
    return this.tradeService.listPriceTiers(req.tenantDb!, variantId);
  }

  @Post('price-tiers')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  upsertPriceTier(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertPriceTierSchema)) body: UpsertPriceTierInput,
  ) {
    return this.tradeService.upsertPriceTier({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('quotations')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  listQuotations(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.tradeService.listQuotations(req.tenantDb!, branchId);
  }

  @Post('quotations')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  createQuotation(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createQuotationSchema)) body: CreateQuotationInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.tradeService.createQuotation({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('quotations/:quotationId/approve')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  approveQuotation(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('quotationId') quotationId: string,
  ) {
    return this.tradeService.approveQuotation(req.tenantDb!, quotationId, user.id);
  }

  @Post('quotations/:quotationId/convert')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  convertQuotation(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('quotationId') quotationId: string,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            warehouseId: uuidSchema,
            customerPoRef: z.string().trim().max(80).optional(),
            salesRepId: uuidSchema.optional(),
            reserveStock: z.boolean().default(true),
          })
          .strict(),
      ),
    )
    body: { warehouseId: string; customerPoRef?: string; salesRepId?: string; reserveStock: boolean },
  ) {
    return this.tradeService.convertQuotationToSalesOrder({
      db: req.tenantDb!,
      quotationId,
      warehouseId: body.warehouseId,
      customerPoRef: body.customerPoRef,
      salesRepId: body.salesRepId,
      reserveStock: body.reserveStock,
      actorUserId: user.id,
    });
  }

  @Get('orders')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  listOrders(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.tradeService.listSalesOrders(req.tenantDb!, branchId);
  }

  @Post('orders')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  createOrder(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSalesOrderSchema)) body: CreateSalesOrderInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.tradeService.createSalesOrder({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('orders/backorders')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  backorders(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.tradeService.listBackorders(req.tenantDb!, branchId);
  }

  @Post('deliveries')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  dispatchDelivery(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(dispatchDeliveryNoteSchema)) body: DispatchDeliveryNoteInput,
  ) {
    return this.tradeService.dispatchDeliveryNote({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('deliveries/invoice')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  invoiceDelivery(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(invoiceDeliveryNoteSchema)) body: InvoiceDeliveryNoteInput,
  ) {
    return this.tradeService.invoiceDeliveryNote({
      db: req.tenantDb!,
      tenant,
      user,
      input: body,
    });
  }

  @Get('cheques')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  listCheques(@Req() req: TenantScopedRequest, @Query('customerId') customerId?: string) {
    return this.tradeService.listCheques(req.tenantDb!, customerId);
  }

  @Post('cheques')
  @RequirePermissions(PERMISSIONS.PAYMENT_RECORD)
  recordCheque(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(recordChequeSchema)) body: RecordChequeInput,
  ) {
    return this.tradeService.recordCheque({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch('cheques/:chequeId/status')
  @RequirePermissions(PERMISSIONS.PAYMENT_RECORD)
  updateChequeStatus(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('chequeId') chequeId: string,
    @Body(
      new ZodValidationPipe(
        z.object({ status: z.enum(['DEPOSITED', 'CLEARED', 'BOUNCED']) }).strict(),
      ),
    )
    body: { status: 'DEPOSITED' | 'CLEARED' | 'BOUNCED' },
  ) {
    return this.tradeService.updateChequeStatus(req.tenantDb!, chequeId, body.status, user.id);
  }

  @Get('advances')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  listAdvances(@Req() req: TenantScopedRequest, @Query('customerId') customerId?: string) {
    return this.tradeService.listAdvances(req.tenantDb!, customerId);
  }

  @Post('advances')
  @RequirePermissions(PERMISSIONS.CUSTOMER_PAYMENT_WRITE)
  recordAdvance(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(recordCustomerAdvanceSchema)) body: RecordCustomerAdvanceInput,
  ) {
    return this.tradeService.recordAdvance({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('warranties')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  listWarranties(@Req() req: TenantScopedRequest) {
    return this.tradeService.listWarranties(req.tenantDb!);
  }

  @Post('warranties')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  createWarranty(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createWarrantyRecordSchema)) body: CreateWarrantyRecordInput,
  ) {
    return this.tradeService.createWarranty({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('reports/profitability')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  profitability(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId: string,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return this.tradeService.getTradeProfitabilityReport(req.tenantDb!, branchId);
  }
}
