import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  createFashionCollectionSchema,
  createFashionStyleMatrixSchema,
  createProductReservationSchema,
  processVariantExchangeSchema,
  recordSalesCommissionSchema,
  settleProductReservationSchema,
  type CreateFashionCollectionInput,
  type CreateFashionStyleMatrixInput,
  type CreateProductReservationInput,
  type ProcessVariantExchangeInput,
  type RecordSalesCommissionInput,
  type SettleProductReservationInput,
} from '@nexora/validation';
import { z } from 'zod';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { FashionService } from './fashion.service';

@ApiTags('Product 03 — Clothing & Fashion POS')
@Controller('fashion')
@RequireModules('fashion.variants')
export class FashionController {
  constructor(private readonly fashionService: FashionService) {}

  @Get('collections')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  listCollections(@Req() req: TenantScopedRequest) {
    return this.fashionService.listCollections(req.tenantDb!);
  }

  @Post('collections')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  createCollection(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createFashionCollectionSchema)) body: CreateFashionCollectionInput,
  ) {
    return this.fashionService.createCollection({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch('collections/:collectionId/markdown')
  @RequirePermissions(PERMISSIONS.PROMOTION_MANAGE)
  updateMarkdown(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('collectionId') collectionId: string,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            markdownBps: z.number().int().min(0).max(9000),
            isClearance: z.boolean().default(false),
          })
          .strict(),
      ),
    )
    body: { markdownBps: number; isClearance: boolean },
  ) {
    return this.fashionService.updateCollectionMarkdown({
      db: req.tenantDb!,
      collectionId,
      markdownBps: body.markdownBps,
      isClearance: body.isClearance,
      actorUserId: user.id,
    });
  }

  @Post('matrix')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  createStyleMatrix(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createFashionStyleMatrixSchema)) body: CreateFashionStyleMatrixInput,
  ) {
    return this.fashionService.createStyleMatrix({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('matrix/availability')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  matrixAvailability(
    @Req() req: TenantScopedRequest,
    @Query('warehouseId') warehouseId?: string,
  ) {
    return this.fashionService.getVariantAvailabilityMatrix(req.tenantDb!, warehouseId);
  }

  @Post('exchanges')
  @RequirePermissions(PERMISSIONS.FASHION_EXCHANGE_WRITE)
  processExchange(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(processVariantExchangeSchema)) body: ProcessVariantExchangeInput,
  ) {
    return this.fashionService.processVariantExchange({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('reservations')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  listReservations(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId?: string,
  ) {
    return this.fashionService.listProductReservations(req.tenantDb!, branchId ? [branchId] : user.branchIds);
  }

  @Post('reservations')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  createReservation(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProductReservationSchema)) body: CreateProductReservationInput,
  ) {
    return this.fashionService.createProductReservation({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Patch('reservations/:reservationId/status')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  updateReservation(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('reservationId') reservationId: string,
    @Body(
      new ZodValidationPipe(
        z.object({ status: z.enum(['COMPLETED', 'CANCELLED', 'EXPIRED']) }).strict(),
      ),
    )
    body: { status: 'COMPLETED' | 'CANCELLED' | 'EXPIRED' },
  ) {
    return this.fashionService.updateReservationStatus({
      db: req.tenantDb!,
      reservationId,
      status: body.status,
      actorUserId: user.id,
    });
  }

  @Post('reservations/:reservationId/settle')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  settleReservation(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('reservationId') reservationId: string,
    @Body(new ZodValidationPipe(settleProductReservationSchema)) body: SettleProductReservationInput,
  ) {
    return this.fashionService.settleProductReservation({
      db: req.tenantDb!,
      reservationId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('commissions')
  @RequirePermissions(PERMISSIONS.COMMISSION_READ)
  listCommissions(@Req() req: TenantScopedRequest) {
    return this.fashionService.listCommissions(req.tenantDb!);
  }

  @Post('commissions')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  recordCommission(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(recordSalesCommissionSchema)) body: RecordSalesCommissionInput,
  ) {
    return this.fashionService.recordSalesCommission({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('commissions/:commissionId/reverse')
  @RequirePermissions(PERMISSIONS.SALES_RETURN_APPROVE)
  reverseCommission(
    @Req() req: TenantScopedRequest,
    @Param('commissionId') commissionId: string,
  ) {
    return this.fashionService.reverseCommission(req.tenantDb!, commissionId);
  }

  @Get('reports/sell-through')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  sellThroughReport(
    @Req() req: TenantScopedRequest,
    @Query('warehouseId') warehouseId?: string,
  ) {
    return this.fashionService.getFashionAnalyticsReport(req.tenantDb!, warehouseId);
  }
}
