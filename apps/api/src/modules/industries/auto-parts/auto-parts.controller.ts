import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  autoPartSearchSchema,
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
import { assertUserBranchAccess } from '../../../common/guards/permission-entitlement.guard';
import { AutoPartsService } from './auto-parts.service';

const reportSchema=z.object({
  lookbackDays:z.string().regex(/^\d{1,3}$/).refine(s=>Number(s)>=7&&Number(s)<=365).optional(),
  page:z.string().regex(/^[1-9]\d{0,4}$/).optional(),
  branchId:z.string().uuid().optional(),
}).strict();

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
    @Query(new ZodValidationPipe(autoPartSearchSchema)) filters: z.output<typeof autoPartSearchSchema>,
  ) {
    return this.autoPartsService.searchParts(req.tenantDb!, { ...filters, year: filters.year ? Number(filters.year) : undefined });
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
  getAnalytics(@Req() req:TenantScopedRequest,@CurrentUser() user:AuthenticatedUser,
    @Query(new ZodValidationPipe(reportSchema)) query:z.infer<typeof reportSchema>) {
    if(query.branchId) assertUserBranchAccess(user.branchIds,query.branchId);
    return this.autoPartsService.getSlowMovingAndProfitabilityReport(req.tenantDb!,
      query.branchId?[query.branchId]:user.branchIds,Number(query.lookbackDays??60),Number(query.page??1));
  }
}
