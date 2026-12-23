import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  consumeTesterStockSchema,
  transferToTesterStockSchema,
  upsertCosmeticsSpecSchema,
  upsertCustomerBeautyProfileSchema,
  type ConsumeTesterStockInput,
  type TransferToTesterStockInput,
  type UpsertCosmeticsSpecInput,
  type UpsertCustomerBeautyProfileInput,
} from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { CosmeticsService } from './cosmetics.service';

@ApiTags('Product 14 — Cosmetics POS (Shades, PAO, Segregated Tester Stock & Beauty Profiles)')
@Controller('cosmetics')
@RequireModules('cosmetics.testers')
export class CosmeticsController {
  constructor(private readonly cosmeticsService: CosmeticsService) {}

  @Get('catalogue')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  listCatalogue(
    @Req() req: TenantScopedRequest,
    @Query('query') query?: string,
    @Query('skinType') skinType?: string,
  ) {
    return this.cosmeticsService.listCatalogue(req.tenantDb!, { query, skinType });
  }

  @Post('specs')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  upsertSpec(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertCosmeticsSpecSchema)) body: UpsertCosmeticsSpecInput,
  ) {
    return this.cosmeticsService.upsertCosmeticsSpec({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('testers')
  @RequirePermissions(PERMISSIONS.TESTER_STOCK_MANAGE)
  listTesters(@Req() req: TenantScopedRequest, @Query('warehouseId') warehouseId?: string) {
    return this.cosmeticsService.listTesterStock(req.tenantDb!, warehouseId);
  }

  @Post('testers/transfer')
  @RequirePermissions(PERMISSIONS.TESTER_STOCK_MANAGE)
  transferToTester(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(transferToTesterStockSchema)) body: TransferToTesterStockInput,
  ) {
    return this.cosmeticsService.transferToTesterStock({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('testers/consume')
  @RequirePermissions(PERMISSIONS.TESTER_STOCK_MANAGE)
  consumeTester(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(consumeTesterStockSchema)) body: ConsumeTesterStockInput,
  ) {
    return this.cosmeticsService.consumeTesterStock({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('beauty-profiles')
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  listBeautyProfiles(@Req() req: TenantScopedRequest) {
    return this.cosmeticsService.listCustomerBeautyProfiles(req.tenantDb!);
  }

  @Post('beauty-profiles')
  @RequirePermissions(PERMISSIONS.CUSTOMER_WRITE)
  upsertBeautyProfile(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertCustomerBeautyProfileSchema))
    body: UpsertCustomerBeautyProfileInput,
  ) {
    return this.cosmeticsService.upsertCustomerBeautyProfile({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('reports/analytics')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  getReports(@Req() req: TenantScopedRequest) {
    return this.cosmeticsService.getReports(req.tenantDb!);
  }
}
