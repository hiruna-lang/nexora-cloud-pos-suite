import { BadRequestException, Injectable } from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { formatMinorToDecimal, multiplyMinorByQuantity } from '@nexora/money';
import { toCsv } from '@nexora/utilities';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';

@Injectable()
export class ReportsService {
  resolveRange(fromStr?: string, toStr?: string): { from: Date; to: Date } {
    const to = toStr ? new Date(toStr) : new Date();
    const from = fromStr
      ? new Date(fromStr)
      : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      throw new BadRequestException({ code: 'INVALID_DATE_RANGE', message: 'Invalid report date range' });
    }
    const maxSpanMs = 366 * 24 * 60 * 60 * 1000;
    if (to.getTime() - from.getTime() > maxSpanMs) {
      throw new BadRequestException({
        code: 'DATE_RANGE_TOO_LARGE',
        message: 'Report range cannot exceed 366 days per query',
      });
    }
    return { from, to };
  }

  async getSalesSummary(params: {
    db: TenantPrismaClient;
    branchIds: string[];
    branchId?: string;
    from?: string;
    to?: string;
  }) {
    if (params.branchId) assertUserBranchAccess(params.branchIds, params.branchId);
    const branchIds = params.branchId ? [params.branchId] : params.branchIds;
    const { from, to } = this.resolveRange(params.from, params.to);
    const saleWhere = {
      status: { in: ['COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED'] as Array<'COMPLETED' | 'PARTIALLY_RETURNED' | 'FULLY_RETURNED'> },
      completedAt: { gte: from, lte: to },
      branchId: { in: branchIds },
    };

    const [salesAgg, returnAgg, paymentBreakdown, topProducts, expensesAgg, returnLines] = await Promise.all([
      params.db.sale.aggregate({
        where: saleWhere,
        _count: { id: true },
        _sum: {
          grossSubtotalMinor: true,
          totalDiscountMinor: true,
          netSubtotalMinor: true,
          serviceChargeMinor: true,
          taxTotalMinor: true,
          grandTotalMinor: true,
          totalCogsMinor: true,
        },
      }),
      params.db.saleReturn.aggregate({
        where: {
          createdAt: { gte: from, lte: to },
          originalSale: { branchId: { in: branchIds } },
        },
        _count: { id: true },
        _sum: { refundTotalMinor: true },
      }),
      params.db.payment.groupBy({
        by: ['method', 'verificationMode'],
        where: { sale: saleWhere },
        _count: { id: true },
        _sum: { amountMinor: true },
      }),
      params.db.saleLine.groupBy({
        by: ['variantId', 'itemNameSnapshot', 'skuSnapshot'],
        where: { sale: saleWhere },
        _sum: { quantity: true, lineTotalMinor: true },
        orderBy: { _sum: { lineTotalMinor: 'desc' } },
        take: 15,
      }),
      params.db.expense.aggregate({
        where: {
          incurredAt: { gte: from, lte: to },
          status: 'APPROVED',
          branchId: { in: branchIds },
        },
        _sum: { amountMinor: true },
      }),
      // Refunds include tax; net sales must drop by the pre-tax part and COGS by restocked cost only
      params.db.$queryRaw<Array<{ net: bigint; cogs: bigint }>>`
        SELECT
          COALESCE(SUM(ROUND(rl."refundMinor"::numeric * (sl."lineTotalMinor" - sl."taxMinor")
            / NULLIF(sl."lineTotalMinor", 0))), 0)::bigint AS net,
          COALESCE(SUM(CASE WHEN rl."disposition" = 'RESTOCKABLE'
            THEN ROUND(sl."unitCostMinor" * rl."quantity") ELSE 0 END), 0)::bigint AS cogs
        FROM sale_return_lines rl
        JOIN sale_returns r ON r."id" = rl."saleReturnId"
        JOIN sale_lines sl ON sl."id" = rl."saleLineId"
        JOIN sales s ON s."id" = sl."saleId"
        WHERE r."createdAt" >= ${from} AND r."createdAt" <= ${to}
          AND s."branchId" = ANY(${branchIds}::text[])`,
    ]);

    const netSalesMinor =
      (salesAgg._sum.netSubtotalMinor ?? 0n) - (returnLines[0]?.net ?? 0n);
    const cogsMinor = (salesAgg._sum.totalCogsMinor ?? 0n) - (returnLines[0]?.cogs ?? 0n);
    const grossProfitMinor = netSalesMinor - cogsMinor;

    return serializeSafeJson({
      disclaimer:
        'Operational POS summary derived from posted database transactions. Not a substitute for statutory accounting ledgers.',
      period: { fromUtc: from.toISOString(), toUtc: to.toISOString() },
      totals: {
        invoiceCount: salesAgg._count.id,
        grossSalesMinor: salesAgg._sum.grossSubtotalMinor ?? 0n,
        discountsMinor: salesAgg._sum.totalDiscountMinor ?? 0n,
        taxMinor: salesAgg._sum.taxTotalMinor ?? 0n,
        serviceChargeMinor: salesAgg._sum.serviceChargeMinor ?? 0n,
        grandTotalMinor: salesAgg._sum.grandTotalMinor ?? 0n,
        refundCount: returnAgg._count.id,
        refundsMinor: returnAgg._sum.refundTotalMinor ?? 0n,
        netSalesMinor,
        cogsMinor,
        grossProfitMinor,
        expensesMinor: expensesAgg._sum.amountMinor ?? 0n,
      },
      paymentBreakdown: paymentBreakdown.map((p) => ({
        method: p.method,
        verificationMode: p.verificationMode,
        count: p._count.id,
        totalMinor: p._sum.amountMinor ?? 0n,
      })),
      topProducts: topProducts.map((tp) => ({
        variantId: tp.variantId,
        sku: tp.skuSnapshot,
        name: tp.itemNameSnapshot,
        quantitySold: tp._sum.quantity?.toString() ?? '0',
        revenueMinor: tp._sum.lineTotalMinor ?? 0n,
      })),
    });
  }

  async getStockValuation(db: TenantPrismaClient, branchIds: string[], warehouseId?: string) {
    const balances = await db.inventoryBalance.findMany({
      where: {
        warehouse: { branchId: { in: branchIds } },
        ...(warehouseId ? { warehouseId } : {}),
      },
      include: {
        warehouse: { select: { code: true, name: true } },
        variant: { select: { sku: true, name: true, sellingPriceMinor: true, reorderLevel: true } },
      },
      take: 1000,
    });

    let totalCostValuation = 0n;
    let totalRetailValuation = 0n;

    const rows = balances.map((b) => {
      const qtyStr = b.quantityOnHand.toString();
      const costVal = multiplyMinorByQuantity(Number(b.weightedAvgCostMinor), qtyStr);
      const retailVal = multiplyMinorByQuantity(Number(b.variant.sellingPriceMinor), qtyStr);
      totalCostValuation += costVal;
      totalRetailValuation += retailVal;
      return {
        warehouseCode: b.warehouse.code,
        sku: b.variant.sku,
        name: b.variant.name,
        quantityOnHand: qtyStr,
        weightedAvgCostMinor: Number(b.weightedAvgCostMinor),
        costValuationMinor: Number(costVal),
        retailValuationMinor: Number(retailVal),
      };
    });

    return {
      costingMethod: 'WEIGHTED_AVERAGE',
      totalCostValuationMinor: Number(totalCostValuation),
      totalRetailValuationMinor: Number(totalRetailValuation),
      itemCount: rows.length,
      items: rows,
    };
  }

  async exportSalesCsv(params: {
    db: TenantPrismaClient;
    branchIds: string[];
    branchId?: string;
    from?: string;
    to?: string;
  }): Promise<string> {
    if (params.branchId) assertUserBranchAccess(params.branchIds, params.branchId);
    const branchIds = params.branchId ? [params.branchId] : params.branchIds;
    const { from, to } = this.resolveRange(params.from, params.to);
    const sales = await params.db.sale.findMany({
      where: {
        status: { in: ['COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED'] },
        completedAt: { gte: from, lte: to },
        branchId: { in: branchIds },
      },
      include: {
        invoice: { select: { invoiceNumber: true } },
        cashier: { select: { fullName: true } },
      },
      orderBy: { completedAt: 'desc' },
      take: 5000,
    });

    return toCsv(
      [
        'Invoice Number',
        'Sale Number',
        'Completed At (UTC)',
        'Status',
        'Cashier',
        'Currency',
        'Gross Subtotal',
        'Discounts',
        'Tax',
        'Service Charge',
        'Grand Total',
      ],
      sales.map((s) => [
        s.invoice?.invoiceNumber ?? '',
        s.saleNumber,
        s.completedAt?.toISOString() ?? '',
        s.status,
        s.cashier.fullName,
        s.currencyCode,
        formatMinorToDecimal(Number(s.grossSubtotalMinor)),
        formatMinorToDecimal(Number(s.totalDiscountMinor)),
        formatMinorToDecimal(Number(s.taxTotalMinor)),
        formatMinorToDecimal(Number(s.serviceChargeMinor)),
        formatMinorToDecimal(Number(s.grandTotalMinor)),
      ]),
    );
  }
}
