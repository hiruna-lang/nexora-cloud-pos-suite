import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { TenantPrisma, type TenantPrismaClient } from '@nexora/db-tenant';
import { formatMinorToDecimal } from '@nexora/money';
import { toCsv } from '@nexora/utilities';
import type {
  ReportDefinitionInput,
  ReportDimension,
  ReportMetric,
  SaveReportInput,
} from '@nexora/validation';
import { reportDefinitionSchema } from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';

const LOCAL_TIME = `(s."completedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Colombo')`;

/** The only SQL fragments a report can use. User input selects keys, never SQL text. */
const DIMENSION_SQL: Record<ReportDimension, string> = {
  day: `to_char(${LOCAL_TIME}, 'YYYY-MM-DD')`,
  month: `to_char(${LOCAL_TIME}, 'YYYY-MM')`,
  branch: `b."name"`,
  cashier: `u."fullName"`,
  category: `coalesce(c."name", 'Uncategorised')`,
  product: `l."skuSnapshot" || ' — ' || l."itemNameSnapshot"`,
};
const COGS = `round(l."unitCostMinor" * l."quantity")`;
const METRIC_SQL: Record<ReportMetric, string> = {
  invoiceCount: `count(DISTINCT s."id")::text`,
  quantity: `sum(l."quantity")::text`,
  netSalesMinor: `sum(l."lineTotalMinor" - l."taxMinor")::text`,
  taxMinor: `sum(l."taxMinor")::text`,
  discountMinor: `sum(l."lineDiscountMinor")::text`,
  cogsMinor: `sum(${COGS})::bigint::text`,
  grossProfitMinor: `sum(l."lineTotalMinor" - l."taxMinor" - ${COGS})::bigint::text`,
};

@Injectable()
export class ReportBuilderService {
  async run(db: TenantPrismaClient, branchIds: string[], definition: ReportDefinitionInput) {
    if (definition.branchId) assertUserBranchAccess(branchIds, definition.branchId);
    const from = new Date(definition.from);
    const to = new Date(definition.to);
    if (from > to || to.getTime() - from.getTime() > 366 * 24 * 60 * 60 * 1000) {
      throw new BadRequestException({
        code: 'INVALID_DATE_RANGE',
        message: 'Choose a valid range of at most 366 days',
      });
    }
    const branches = definition.branchId ? [definition.branchId] : branchIds;
    const columns = [
      ...definition.dimensions.map((d) => `${DIMENSION_SQL[d]} AS "${d}"`),
      ...definition.metrics.map((m) => `${METRIC_SQL[m]} AS "${m}"`),
    ].join(', ');
    const positions = definition.dimensions.map((_, i) => String(i + 1)).join(', ');

    const rows =
      branches.length === 0
        ? []
        : await db.$queryRaw<Array<Record<string, string>>>(TenantPrisma.sql`
            SELECT ${TenantPrisma.raw(columns)}
            FROM sale_lines l
            JOIN sales s ON s."id" = l."saleId"
            JOIN branches b ON b."id" = s."branchId"
            JOIN users u ON u."id" = s."cashierId"
            JOIN product_variants v ON v."id" = l."variantId"
            JOIN products p ON p."id" = v."productId"
            LEFT JOIN categories c ON c."id" = p."categoryId"
            WHERE s."status" IN ('COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED')
              AND s."completedAt" >= ${from} AND s."completedAt" <= ${to}
              AND s."branchId" IN (${TenantPrisma.join(branches)})
            GROUP BY ${TenantPrisma.raw(positions)}
            ORDER BY ${TenantPrisma.raw(positions)}
            LIMIT ${definition.limit + 1}`);

    return {
      basis: 'Posted sale lines before returns. Service charge and cash rounding are excluded.',
      dimensions: definition.dimensions,
      metrics: definition.metrics,
      truncated: rows.length > definition.limit,
      rows: rows
        .slice(0, definition.limit)
        .map((r) =>
          Object.fromEntries(
            Object.entries(r).map(([k, v]) => [
              k,
              k.endsWith('Minor') || k === 'invoiceCount' ? Number(v) : v,
            ]),
          ),
        ),
    };
  }

  async exportCsv(db: TenantPrismaClient, branchIds: string[], definition: ReportDefinitionInput) {
    const result = await this.run(db, branchIds, definition);
    const columns = [...result.dimensions, ...result.metrics];
    return toCsv(
      columns.map((c) => c.replace(/Minor$/, '')),
      result.rows.map((r) =>
        columns.map((c) => (c.endsWith('Minor') ? formatMinorToDecimal(Number(r[c])) : r[c])),
      ),
    );
  }

  async list(db: TenantPrismaClient, userId: string) {
    return serializeSafeJson(
      await db.savedReport.findMany({ where: { createdById: userId }, orderBy: { name: 'asc' } }),
    );
  }

  async save(db: TenantPrismaClient, userId: string, branchIds: string[], input: SaveReportInput) {
    if (input.definition.branchId) assertUserBranchAccess(branchIds, input.definition.branchId);
    const definition = reportDefinitionSchema.parse(input.definition);
    return serializeSafeJson(
      await db.savedReport.upsert({
        where: { createdById_name: { createdById: userId, name: input.name } },
        create: { name: input.name, definition, createdById: userId },
        update: { definition },
      }),
    );
  }

  async remove(db: TenantPrismaClient, userId: string, reportId: string) {
    const removed = await db.savedReport.deleteMany({
      where: { id: reportId, createdById: userId },
    });
    if (removed.count === 0) {
      throw new NotFoundException({
        code: 'SAVED_REPORT_NOT_FOUND',
        message: 'Saved report not found',
      });
    }
    return { id: reportId, removed: true };
  }
}
