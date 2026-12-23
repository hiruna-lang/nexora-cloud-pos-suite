import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  addVehicleFitmentSchema,
  createCoreExchangeSchema,
  upsertAutoPartSpecSchema,
  type AddVehicleFitmentInput,
  type CreateCoreExchangeInput,
  type UpsertAutoPartSpecInput,
} from '@nexora/validation';
import { z } from 'zod';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { AutoPartsService } from './auto-parts.service';

const returnCoreBodySchema = z
  .object({
    creditToStoreAccount: z.boolean().default(true),
  })
  .strict();

@ApiTags('Product 12 — Auto Parts POS (OEM Numbers, Verified Fitment & Core Exchanges)')
@Controller('auto-parts')
@RequireModules('auto_parts.fitment')
export class AutoPartsController {
  constructor(private readonly autoPartsService: AutoPartsService) {}

  @Get('search')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  searchParts(
    @Req() req: TenantScopedRequest,
    @Query('query') query?: string,
    @Query('make') make?: string,
    @Query('model') model?: string,
    @Query('year') year?: string,
    @Query('engineCode') engineCode?: string,
    @Query('grade') grade?: string,
  ) {
    const parsedYear = year ? Number(year) : undefined;
    return this.autoPartsService.searchParts(req.tenantDb!, {
      query,
      make,
      model,
      year: parsedYear && !Number.isNaN(parsedYear) ? parsedYear : undefined,
      engineCode,
      grade,
    });
  }

  @Post('specs')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  upsertSpec(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertAutoPartSpecSchema)) body: UpsertAutoPartSpecInput,
  ) {
    return this.autoPartsService.upsertAutoPartSpec({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('fitments')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  addFitment(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(addVehicleFitmentSchema)) body: AddVehicleFitmentInput,
  ) {
    return this.autoPartsService.addVerifiedVehicleFitment({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('core-exchanges')
  @RequirePermissions(PERMISSIONS.SALES_READ)
  listCoreExchanges(
    @Req() req: TenantScopedRequest,
    @Query('customerId') customerId?: string,
    @Query('status') status?: string,
  ) {
    return this.autoPartsService.listCoreExchanges(req.tenantDb!, customerId, status);
  }

  @Post('core-exchanges')
  @RequirePermissions(PERMISSIONS.POS_SELL)
  createCoreExchange(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCoreExchangeSchema)) body: CreateCoreExchangeInput,
  ) {
    return this.autoPartsService.createCoreExchange({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('core-exchanges/:exchangeId/return')
  @RequirePermissions(PERMISSIONS.SALES_RETURN_CREATE)
  returnCore(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('exchangeId') exchangeId: string,
    @Body(new ZodValidationPipe(returnCoreBodySchema)) body: { creditToStoreAccount: boolean },
  ) {
    return this.autoPartsService.returnCoreAndRefundDeposit({
      db: req.tenantDb!,
      exchangeId,
      creditToStoreAccount: body.creditToStoreAccount,
      actorUserId: user.id,
    });
  }

  @Get('reports/analytics')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  getAnalytics(@Req() req: TenantScopedRequest, @Query('lookbackDays') lookbackDays?: string) {
    const days = lookbackDays ? Math.max(7, Math.min(365, Number(lookbackDays) || 60)) : 60;
    return this.autoPartsService.getSlowMovingAndProfitabilityReport(req.tenantDb!, days);
  }
}
