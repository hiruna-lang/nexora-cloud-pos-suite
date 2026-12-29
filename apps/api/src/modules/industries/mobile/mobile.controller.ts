import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import {
  consumeRepairPartSchema,
  createRepairJobCardSchema,
  createTradeInSchema,
  receiveSerialisedDeviceSchema,
  recordInstallmentPaymentSchema,
  sellSerialisedDeviceSchema,
  updateRepairJobCardSchema,
  warrantyClaimSchema,
  type ConsumeRepairPartInput,
  type CreateRepairJobCardInput,
  type CreateTradeInInput,
  type ReceiveSerialisedDeviceInput,
  type RecordInstallmentPaymentInput,
  type SellSerialisedDeviceInput,
  type UpdateRepairJobCardInput,
  type WarrantyClaimInput,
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
import { MobileService } from './mobile.service';

const reserveSerialBodySchema = z
  .object({
    reserve: z.boolean(),
    customerId: z.string().uuid().optional(),
  })
  .strict();

@ApiTags('Product 06 — Mobile & Electronics POS (IMEI, Warranties, Trade-Ins & Repairs)')
@Controller('mobile')
@RequireModules('mobile.imei')
export class MobileController {
  constructor(private readonly mobileService: MobileService) {}

  @Get('serials')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  listSerials(
    @Req() req: TenantScopedRequest,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('warehouseId') warehouseId?: string,
  ) {
    return this.mobileService.listSerials(req.tenantDb!, { search, status, warehouseId });
  }

  @Get('devices/:serialOrImei/history')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  getDeviceHistory(@Req() req: TenantScopedRequest, @Param('serialOrImei') serialOrImei: string) {
    return this.mobileService.getDeviceHistory(req.tenantDb!, serialOrImei);
  }

  @Post('serials/receive')
  @RequirePermissions(PERMISSIONS.GRN_RECEIVE)
  receiveSerial(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(receiveSerialisedDeviceSchema)) body: ReceiveSerialisedDeviceInput,
  ) {
    return this.mobileService.receiveSerialisedDevice({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch('serials/:serialId/reservation')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  toggleReservation(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('serialId') serialId: string,
    @Body(new ZodValidationPipe(reserveSerialBodySchema))
    body: { reserve: boolean; customerId?: string },
  ) {
    return this.mobileService.setSerialReservation({
      db: req.tenantDb!,
      serialId,
      reserve: body.reserve,
      customerId: body.customerId,
      actorUserId: user.id,
    });
  }

  @Post('serials/sell')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  sellSerial(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(sellSerialisedDeviceSchema)) body: SellSerialisedDeviceInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.mobileService.sellSerialisedDevice({
      db: req.tenantDb!,
      tenant,
      user,
      input: body,
    });
  }

  @Get('warranties')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  listWarranties(@CurrentUser() user: AuthenticatedUser, @Req() req: TenantScopedRequest, @Query('search') search?: string) {
    return this.mobileService.listWarranties(req.tenantDb!, user.branchIds, search);
  }

  @Post('warranties/:warrantyId/claim')
  @RequirePermissions(PERMISSIONS.SALES_RETURN_CREATE)
  claimWarranty(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('warrantyId') warrantyId: string,
    @Body(new ZodValidationPipe(warrantyClaimSchema)) body: WarrantyClaimInput,
  ) {
    return this.mobileService.processWarrantyClaim({
      db: req.tenantDb!,
      warrantyId,
      branchIds:user.branchIds,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('warranties/:warrantyId/certificate')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  renderCertificate(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @Param('warrantyId') warrantyId: string,
  ) {
    return this.mobileService.renderWarrantyCertificateHtml(
      req.tenantDb!,
      warrantyId,
      tenant.isDemo,
      user.branchIds,
    );
  }

  @Get('trade-ins')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  listTradeIns(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.mobileService.listTradeIns(req.tenantDb!, branchId);
  }

  @Post('trade-ins')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  createTradeIn(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createTradeInSchema)) body: CreateTradeInInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.mobileService.createTradeIn({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('installments')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  listInstallments(@Req() req: TenantScopedRequest, @Query('customerId') customerId?: string) {
    return this.mobileService.listInstallmentPlans(req.tenantDb!, customerId);
  }

  @Post('installments/:planId/pay')
  @RequirePermissions(PERMISSIONS.CUSTOMER_PAYMENT_WRITE)
  payInstallment(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('planId') planId: string,
    @Body(new ZodValidationPipe(recordInstallmentPaymentSchema)) body: RecordInstallmentPaymentInput,
  ) {
    return this.mobileService.recordInstallmentPayment({
      db: req.tenantDb!,
      planId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('repairs')
  @RequireModules('mobile.repairs')
  @RequirePermissions(PERMISSIONS.MOBILE_REPAIR_MANAGE)
  listRepairs(
    @Req() req: TenantScopedRequest,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    return this.mobileService.listRepairJobCards(req.tenantDb!, branchId, status);
  }

  @Post('repairs')
  @RequireModules('mobile.repairs')
  @RequirePermissions(PERMISSIONS.MOBILE_REPAIR_MANAGE)
  createRepair(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createRepairJobCardSchema)) body: CreateRepairJobCardInput,
  ) {
    assertUserBranchAccess(user.branchIds, body.branchId);
    return this.mobileService.createRepairJobCard({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch('repairs/:jobId')
  @RequireModules('mobile.repairs')
  @RequirePermissions(PERMISSIONS.MOBILE_REPAIR_MANAGE)
  updateRepair(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('jobId') jobId: string,
    @Body(new ZodValidationPipe(updateRepairJobCardSchema)) body: UpdateRepairJobCardInput,
  ) {
    return this.mobileService.updateRepairJobCard({
      db: req.tenantDb!,
      jobId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('repairs/:jobId/parts')
  @RequireModules('mobile.repairs')
  @RequirePermissions(PERMISSIONS.MOBILE_REPAIR_MANAGE)
  consumePart(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('jobId') jobId: string,
    @Body(new ZodValidationPipe(consumeRepairPartSchema)) body: ConsumeRepairPartInput,
  ) {
    return this.mobileService.consumeRepairPart({
      db: req.tenantDb!,
      jobId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('repairs/reports/profitability')
  @RequireModules('mobile.repairs')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  getRepairProfitability(@Req() req: TenantScopedRequest, @Query('branchId') branchId?: string) {
    return this.mobileService.getRepairProfitabilityReport(req.tenantDb!, branchId);
  }
}
