import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  createSettlementBatchSchema,
  reportDefinitionSchema,
  resolveSettlementLineSchema,
  saveReportSchema,
  type CreateSettlementBatchInput,
  type ReportDefinitionInput,
  type ResolveSettlementLineInput,
  type SaveReportInput,
} from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { FinanceService } from './finance.service';
import { ReportBuilderService } from './report-builder.service';

@ApiTags('Finance, Reconciliation & Report Builder')
@Controller('finance')
@RequireModules('core.reports')
export class FinanceController {
  constructor(
    private readonly finance: FinanceService,
    private readonly builder: ReportBuilderService,
  ) {}

  @Get('balances')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  balances(@Req() req: TenantScopedRequest) {
    return this.finance.getBalances(req.tenantDb!);
  }

  @Get('cash-flow')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  cashFlow(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.finance.getCashFlow({
      db: req.tenantDb!,
      branchIds: user.branchIds,
      branchId,
      from,
      to,
    });
  }

  @Get('settlements')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  settlements(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId?: string,
  ) {
    return this.finance.listSettlements(req.tenantDb!, user.branchIds, branchId);
  }

  @Post('settlements')
  @RequirePermissions(PERMISSIONS.FINANCE_RECONCILE)
  createSettlement(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSettlementBatchSchema)) body: CreateSettlementBatchInput,
  ) {
    return this.finance.createSettlement({
      db: req.tenantDb!,
      branchIds: user.branchIds,
      actorUserId: user.id,
      input: body,
    });
  }

  @Post('settlements/lines/:lineId/resolve')
  @RequirePermissions(PERMISSIONS.FINANCE_RECONCILE)
  resolveLine(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('lineId') lineId: string,
    @Body(new ZodValidationPipe(resolveSettlementLineSchema)) body: ResolveSettlementLineInput,
  ) {
    return this.finance.resolveSettlementLine({
      db: req.tenantDb!,
      branchIds: user.branchIds,
      actorUserId: user.id,
      lineId,
      input: body,
    });
  }

  @Post('report-builder/run')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  runReport(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(reportDefinitionSchema)) body: ReportDefinitionInput,
  ) {
    return this.builder.run(req.tenantDb!, user.branchIds, body);
  }

  @Post('report-builder/export.csv')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.REPORTS_EXPORT)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  exportReport(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(reportDefinitionSchema)) body: ReportDefinitionInput,
  ) {
    return this.builder.exportCsv(req.tenantDb!, user.branchIds, body);
  }

  @Get('saved-reports')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  savedReports(@Req() req: TenantScopedRequest, @CurrentUser() user: AuthenticatedUser) {
    return this.builder.list(req.tenantDb!, user.id);
  }

  @Post('saved-reports')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  saveReport(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(saveReportSchema)) body: SaveReportInput,
  ) {
    return this.builder.save(req.tenantDb!, user.id, user.branchIds, body);
  }

  @Delete('saved-reports/:reportId')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  removeReport(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('reportId') reportId: string,
  ) {
    return this.builder.remove(req.tenantDb!, user.id, reportId);
  }
}
