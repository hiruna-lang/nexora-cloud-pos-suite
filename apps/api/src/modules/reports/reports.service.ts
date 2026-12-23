import { BadRequestException, Injectable } from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import { formatMinorToDecimal, multiplyMinorByQuantity } from '@nexora/money';
import { toCsv } from '@nexora/utilities';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';

@Injectable()
export class ReportsService {
  private resolveRange(fromStr?: string, toStr?: string): { from: Date; to: Date } {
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
    branchId?: string;
    from?: string;
    to?: string;
  }) {
    const { from, to } = this.resolveRange(params.from, params.to);
    const saleWhere = {
      status: { in: ['COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED'] as Array<'COMPLETED' | 'PARTIALLY_RETURNED' | 'FULLY_RETURNED'> },
      completedAt: { gte: from, lte: to },
      ...(params.branchId ? { branchId: params.branchId } : {}),
    };

    const [salesAgg, returnAgg, paymentBreakdown, topProducts, expensesAgg] = await Promise.all([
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
          ...(params.branchId ? { originalSale: { branchId: params.branchId } } : {}),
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
          ...(params.branchId ? { branchId: params.branchId } : {}),
        },
        _sum: { amountMinor: true },
      }),
    ]);

    const netSalesMinor =
      (salesAgg._sum.netSubtotalMinor ?? 0n) - (returnAgg._sum.refundTotalMinor ?? 0n);
    const cogsMinor = salesAgg._sum.totalCogsMinor ?? 0n;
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

  async getStockValuation(db: TenantPrismaClient, warehouseId?: string) {
    const balances = await db.inventoryBalance.findMany({
      where: warehouseId ? { warehouseId } : undefined,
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
    branchId?: string;
    from?: string;
    to?: string;
  }): Promise<string> {
    const { from, to } = this.resolveRange(params.from, params.to);
    const sales = await params.db.sale.findMany({
      where: {
        status: { in: ['COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED'] },
        completedAt: { gte: from, lte: to },
        ...(params.branchId ? { branchId: params.branchId } : {}),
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
