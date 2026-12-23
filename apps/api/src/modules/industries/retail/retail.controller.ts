import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import {
  adjustLoyaltyPointsSchema,
  barcodeLabelRequestSchema,
  commitProductImportSchema,
  createPromotionSchema,
  evaluatePromotionsSchema,
  issueGiftVoucherSchema,
  previewProductImportSchema,
  redeemGiftVoucherSchema,
  setCustomerPriceSchema,
  type AdjustLoyaltyPointsInput,
  type BarcodeLabelRequestInput,
  type CommitProductImportInput,
  type CreatePromotionInput,
  type EvaluatePromotionsInput,
  type IssueGiftVoucherInput,
  type PreviewProductImportInput,
  type RedeemGiftVoucherInput,
  type SetCustomerPriceInput,
} from '@nexora/validation';
import {
  CurrentTenant,
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { RetailService } from './retail.service';

@ApiTags('Product 02 — Retail POS, Promotions, Import & Loyalty')
@Controller('retail')
export class RetailController {
  constructor(private readonly retailService: RetailService) {}

  @Post('import/preview')
  @RequireModules('core.catalogue')
  @RequirePermissions(PERMISSIONS.PRODUCT_IMPORT)
  previewImport(
    @Req() req: TenantScopedRequest,
    @Body(new ZodValidationPipe(previewProductImportSchema)) body: PreviewProductImportInput,
  ) {
    return this.retailService.previewProductImport(req.tenantDb!, body);
  }

  @Post('import/commit')
  @RequireModules('core.catalogue')
  @RequirePermissions(PERMISSIONS.PRODUCT_IMPORT)
  commitImport(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(commitProductImportSchema)) body: CommitProductImportInput,
  ) {
    return this.retailService.commitProductImport({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('barcode-labels')
  @RequireModules('core.catalogue')
  @RequirePermissions(PERMISSIONS.PRINT_EXECUTE)
  barcodeLabels(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(barcodeLabelRequestSchema)) body: BarcodeLabelRequestInput,
  ) {
    return this.retailService.generateBarcodeLabels(
      req.tenantDb!,
      tenant.businessName,
      tenant.currencyCode,
      body,
    );
  }

  @Get('promotions')
  @RequireModules('retail.promotions')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  listPromotions(@Req() req: TenantScopedRequest) {
    return this.retailService.listPromotions(req.tenantDb!);
  }

  @Post('promotions')
  @RequireModules('retail.promotions')
  @RequirePermissions(PERMISSIONS.PROMOTION_MANAGE)
  createPromotion(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPromotionSchema)) body: CreatePromotionInput,
  ) {
    return this.retailService.createPromotion({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('promotions/evaluate')
  @RequireModules('retail.promotions')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  evaluatePromotions(
    @Req() req: TenantScopedRequest,
    @Body(new ZodValidationPipe(evaluatePromotionsSchema)) body: EvaluatePromotionsInput,
  ) {
    return this.retailService.evaluatePromotions(req.tenantDb!, body);
  }

  @Get('vouchers')
  @RequireModules('retail.promotions')
  @RequirePermissions(PERMISSIONS.VOUCHER_MANAGE)
  listVouchers(@Req() req: TenantScopedRequest) {
    return this.retailService.listGiftVouchers(req.tenantDb!);
  }

  @Post('vouchers')
  @RequireModules('retail.promotions')
  @RequirePermissions(PERMISSIONS.VOUCHER_MANAGE)
  issueVoucher(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(issueGiftVoucherSchema)) body: IssueGiftVoucherInput,
  ) {
    return this.retailService.issueGiftVoucher({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('vouchers/redeem')
  @RequireModules('retail.promotions')
  @RequirePermissions(PERMISSIONS.PAYMENT_RECORD)
  redeemVoucher(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(redeemGiftVoucherSchema)) body: RedeemGiftVoucherInput,
  ) {
    return this.retailService.redeemGiftVoucher({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('loyalty/:customerId')
  @RequireModules('core.customers')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  loyaltyHistory(@Req() req: TenantScopedRequest, @Param('customerId') customerId: string) {
    return this.retailService.listLoyaltyHistory(req.tenantDb!, customerId);
  }

  @Post('loyalty/adjust')
  @RequireModules('core.customers')
  @RequirePermissions(PERMISSIONS.LOYALTY_MANAGE)
  adjustLoyalty(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(adjustLoyaltyPointsSchema)) body: AdjustLoyaltyPointsInput,
  ) {
    return this.retailService.adjustLoyaltyPoints({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('customer-prices')
  @RequireModules('core.customers')
  @RequirePermissions(PERMISSIONS.PROMOTION_MANAGE)
  setCustomerPrice(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(setCustomerPriceSchema)) body: SetCustomerPriceInput,
  ) {
    return this.retailService.setCustomerPrice({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }
}
