import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  configureSupermarketProductSchema,
  convertPackToUnitsSchema,
  recordShrinkageSchema,
  scaleBarcodeConfigSchema,
  supermarketFefoDeductSchema,
  type ConfigureSupermarketProductInput,
  type ConvertPackToUnitsInput,
  type RecordShrinkageInput,
  type ScaleBarcodeConfigInput,
  type SupermarketFefoDeductInput,
} from '@nexora/validation';
import { z } from 'zod';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../../common/decorators/auth.decorators';
import { assertUserBranchAccess } from '../../../common/guards/permission-entitlement.guard';
import type { TenantScopedRequest } from '../../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { SupermarketService } from './supermarket.service';

@ApiTags('Product 04 — Supermarket POS (PLU, Scale Barcodes, FEFO & Shrinkage)')
@Controller('supermarket')
@RequireModules('supermarket.weighted_barcodes')
export class SupermarketController {
  constructor(private readonly supermarketService: SupermarketService) {}

  @Get('scale-config')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  getScaleConfig(@Req() req: TenantScopedRequest) {
    return this.supermarketService.getScaleConfig(req.tenantDb!);
  }

  @Patch('scale-config')
  @RequirePermissions(PERMISSIONS.SETTINGS_UPDATE)
  updateScaleConfig(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(scaleBarcodeConfigSchema)) body: ScaleBarcodeConfigInput,
  ) {
    return this.supermarketService.updateScaleConfig({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch('products/:productId/config')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  configureProduct(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(configureSupermarketProductSchema))
    body: ConfigureSupermarketProductInput,
  ) {
    return this.supermarketService.configureProduct({
      db: req.tenantDb!,
      productId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('scan/:code')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  scanLaneCode(
    @Req() req: TenantScopedRequest,
    @Param('code') code: string,
    @Query('warehouseId') warehouseId: string,
  ) {
    return this.supermarketService.scanLaneCode(req.tenantDb!, warehouseId, code);
  }

  @Get('batches')
  @RequireModules('supermarket.fefo')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  listBatches(
    @Req() req: TenantScopedRequest,
    @Query('warehouseId') warehouseId: string,
    @Query('nearExpiryDays') nearExpiryDays?: string,
  ) {
    return this.supermarketService.listBatches(
      req.tenantDb!,
      warehouseId,
      nearExpiryDays ? Number(nearExpiryDays) : 30,
    );
  }

  @Patch('batches/:batchId/restriction')
  @RequireModules('supermarket.fefo')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST_APPROVE)
  updateBatchRestriction(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('batchId') batchId: string,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            isQuarantined: z.boolean().optional(),
            isRecalled: z.boolean().optional(),
          })
          .strict(),
      ),
    )
    body: { isQuarantined?: boolean; isRecalled?: boolean },
  ) {
    return this.supermarketService.updateBatchRestriction({
      db: req.tenantDb!,
      batchId,
      isQuarantined: body.isQuarantined,
      isRecalled: body.isRecalled,
      actorUserId: user.id,
    });
  }

  @Post('batches/deduct-fefo')
  @RequireModules('supermarket.fefo')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  deductFefo(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(supermarketFefoDeductSchema)) body: SupermarketFefoDeductInput,
  ) {
    return this.supermarketService.deductFefoBatchStock({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('pack-convert')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  packConvert(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(convertPackToUnitsSchema)) body: ConvertPackToUnitsInput,
  ) {
    return this.supermarketService.convertPackToUnits({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('shrinkage')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  listShrinkage(@Req() req: TenantScopedRequest, @Query('warehouseId') warehouseId?: string) {
    return this.supermarketService.listShrinkage(req.tenantDb!, warehouseId);
  }

  @Post('shrinkage')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  recordShrinkage(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(recordShrinkageSchema)) body: RecordShrinkageInput,
  ) {
    return this.supermarketService.recordShrinkage({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('reorder-suggestions')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  reorderSuggestions(@Req() req: TenantScopedRequest, @Query('warehouseId') warehouseId: string) {
    return this.supermarketService.getReorderSuggestions(req.tenantDb!, warehouseId);
  }

  @Post('void-sale/:saleId')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  voidHeldSale(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('saleId') saleId: string,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            managerEmail: z.string().trim().email(),
            passwordOrPin: z.string().min(4).max(128),
            reason: z.string().trim().min(3).max(300),
          })
          .strict(),
      ),
    )
    body: { managerEmail: string; passwordOrPin: string; reason: string },
  ) {
    return this.supermarketService.voidHeldSaleWithManagerApproval({
      db: req.tenantDb!,
      saleId,
      managerEmail: body.managerEmail,
      passwordOrPin: body.passwordOrPin,
      reason: body.reason,
      actorUserId: user.id,
    });
  }

  @Get('reports/operations')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  reports(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId: string,
  ) {
    assertUserBranchAccess(user.branchIds, branchId);
    return this.supermarketService.getOperationalReports(req.tenantDb!, branchId);
  }
}
