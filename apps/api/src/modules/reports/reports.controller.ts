import { Controller, Get, Header, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import { RequireModules, RequirePermissions } from '../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ReportsService } from './reports.service';

@ApiTags('Operational Reports')
@Controller('reports')
@RequireModules('core.reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('sales-summary')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  salesSummary(
    @Req() req: TenantScopedRequest,
    @Query('branchId') branchId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getSalesSummary({
      db: req.tenantDb!,
      branchId,
      from,
      to,
    });
  }

  @Get('stock-valuation')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  stockValuation(@Req() req: TenantScopedRequest, @Query('warehouseId') warehouseId?: string) {
    return this.reportsService.getStockValuation(req.tenantDb!, warehouseId);
  }

  @Get('sales-export.csv')
  @RequirePermissions(PERMISSIONS.REPORTS_EXPORT)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="nexora-sales-export.csv"')
  exportCsv(
    @Req() req: TenantScopedRequest,
    @Query('branchId') branchId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.exportSalesCsv({
      db: req.tenantDb!,
      branchId,
      from,
      to,
    });
  }
}
