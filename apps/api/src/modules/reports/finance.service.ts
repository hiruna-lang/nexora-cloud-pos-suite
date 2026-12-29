import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import type { CreateSettlementBatchInput, ResolveSettlementLineInput } from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { assertUserBranchAccess } from '../../common/guards/permission-entitlement.guard';
import { ReportsService } from './reports.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const POSTED = ['COMPLETED', 'PARTIALLY_RETURNED', 'FULLY_RETURNED'] as const;
/** Methods that move no money at the time of sale. */
const NON_CASH_METHODS = ['CREDIT', 'GIFT_VOUCHER', 'STORE_CREDIT'] as const;

export interface Ageing {
  days0To30Minor: bigint;
  days31To60Minor: bigint;
  days61To90Minor: bigint;
  over90DaysMinor: bigint;
  unattributedMinor: bigint;
}

/**
 * Splits an open balance over its newest charges (older charges were settled first).
 * Any part not explained by a charge is reported as unattributed, never guessed.
 */
export function ageBalance(
  balanceMinor: bigint,
  charges: Array<{ date: Date; amountMinor: bigint }>,
  now: Date,
): Ageing {
  const ageing: Ageing = {
    days0To30Minor: 0n,
    days31To60Minor: 0n,
    days61To90Minor: 0n,
    over90DaysMinor: 0n,
    unattributedMinor: 0n,
  };
  let open = balanceMinor;
  for (const c of [...charges].sort((a, b) => b.date.getTime() - a.date.getTime())) {
    if (open <= 0n) break;
    const part = c.amountMinor < open ? c.amountMinor : open;
    open -= part;
    const days = Math.floor((now.getTime() - c.date.getTime()) / DAY_MS);
    if (days <= 30) ageing.days0To30Minor += part;
    else if (days <= 60) ageing.days31To60Minor += part;
    else if (days <= 90) ageing.days61To90Minor += part;
    else ageing.over90DaysMinor += part;
  }
  if (open > 0n) ageing.unattributedMinor = open;
  return ageing;
}

@Injectable()
export class FinanceService {
  constructor(private readonly reports: ReportsService) {}

  async getBalances(db: TenantPrismaClient) {
    const now = new Date();
    const [customers, suppliers] = await Promise.all([
      db.customer.findMany({
        where: { balanceMinor: { gt: 0 } },
        select: { id: true, code: true, name: true, balanceMinor: true, creditLimitMinor: true },
        orderBy: { balanceMinor: 'desc' },
      }),
      db.supplier.findMany({
        where: { balanceMinor: { gt: 0 } },
        select: { id: true, code: true, name: true, balanceMinor: true },
        orderBy: { balanceMinor: 'desc' },
      }),
    ]);
    const [creditSales, receipts] = await Promise.all([
      db.payment.findMany({
        where: {
          method: 'CREDIT',
          sale: { customerId: { in: customers.map((c) => c.id) }, status: { in: [...POSTED] } },
        },
        select: { amountMinor: true, recordedAt: true, sale: { select: { customerId: true } } },
      }),
      db.goodsReceipt.findMany({
        where: { supplierId: { in: suppliers.map((s) => s.id) } },
        select: { supplierId: true, totalCostMinor: true, receivedAt: true },
      }),
    ]);
    const group = (rows: Array<{ key: string; date: Date; amountMinor: bigint }>) => {
      const map = new Map<string, Array<{ date: Date; amountMinor: bigint }>>();
      for (const r of rows) map.set(r.key, [...(map.get(r.key) ?? []), r]);
      return map;
    };
    const salesBy = group(
      creditSales.map((p) => ({
        key: p.sale.customerId!,
        date: p.recordedAt,
        amountMinor: p.amountMinor,
      })),
    );
    const receiptsBy = group(
      receipts.map((r) => ({
        key: r.supplierId,
        date: r.receivedAt,
        amountMinor: r.totalCostMinor,
      })),
    );
    const receivables = customers.map((c) => ({
      ...c,
      overLimit: c.balanceMinor > c.creditLimitMinor,
      ageing: ageBalance(c.balanceMinor, salesBy.get(c.id) ?? [], now),
    }));
    const payables = suppliers.map((s) => ({
      ...s,
      ageing: ageBalance(s.balanceMinor, receiptsBy.get(s.id) ?? [], now),
    }));
    const total = (rows: Array<{ balanceMinor: bigint }>) =>
      rows.reduce((sum, r) => sum + r.balanceMinor, 0n);
    return serializeSafeJson({
      scope: 'Customer and supplier accounts are shared by all branches.',
      receivableMinor: total(receivables),
      payableMinor: total(payables),
      receivables: receivables.slice(0, 100),
      payables: payables.slice(0, 100),
    });
  }

  async getCashFlow(params: {
    db: TenantPrismaClient;
    branchIds: string[];
    branchId?: string;
    from?: string;
    to?: string;
  }) {
    if (params.branchId) assertUserBranchAccess(params.branchIds, params.branchId);
    const { db } = params;
    const { from, to } = this.reports.resolveRange(params.from, params.to);
    const branch = { branchId: { in: params.branchId ? [params.branchId] : params.branchIds } };
    const range = { gte: from, lte: to };
    const [sales, refunds, expenses, customerPayments, supplierPayments, summary] =
      await Promise.all([
        db.payment.groupBy({
          by: ['method'],
          where: {
            method: { notIn: [...NON_CASH_METHODS] },
            sale: { ...branch, status: { in: [...POSTED] }, completedAt: range },
          },
          _sum: { amountMinor: true },
        }),
        db.saleReturn.aggregate({
          where: {
            createdAt: range,
            refundMethod: { notIn: [...NON_CASH_METHODS] },
            originalSale: branch,
          },
          _sum: { refundTotalMinor: true },
        }),
        db.expense.aggregate({
          where: { ...branch, status: 'APPROVED', incurredAt: range },
          _sum: { amountMinor: true },
        }),
        db.customerPayment.aggregate({
          where: { receivedAt: range, method: { notIn: [...NON_CASH_METHODS] } },
          _sum: { amountMinor: true },
        }),
        db.supplierPayment.aggregate({
          where: { paidAt: range, method: { notIn: [...NON_CASH_METHODS] } },
          _sum: { amountMinor: true },
        }),
        this.reports.getSalesSummary(params),
      ]);
    const receipts = sales.reduce((sum, s) => sum + (s._sum.amountMinor ?? 0n), 0n);
    const refundsMinor = refunds._sum.refundTotalMinor ?? 0n;
    const expensesMinor = expenses._sum.amountMinor ?? 0n;
    return serializeSafeJson({
      disclaimer:
        'Operational cash movement, not a statutory cash flow statement. Have an accountant review the definitions before using them for accounts.',
      period: summary.period,
      branch: {
        salesReceipts: sales.map((s) => ({
          method: s.method,
          amountMinor: s._sum.amountMinor ?? 0n,
        })),
        salesReceiptsMinor: receipts,
        refundsMinor,
        expensesMinor,
        netMinor: receipts - refundsMinor - expensesMinor,
      },
      // These ledgers carry no branch, so they are never added to a branch total
      allBranches: {
        customerCollectionsMinor: customerPayments._sum.amountMinor ?? 0n,
        supplierPaymentsMinor: supplierPayments._sum.amountMinor ?? 0n,
      },
      margin: {
        netSalesMinor: summary.totals.netSalesMinor,
        cogsMinor: summary.totals.cogsMinor,
        grossProfitMinor: summary.totals.grossProfitMinor,
      },
    });
  }

  // --- POS-27: settlement matching ---

  async listSettlements(db: TenantPrismaClient, branchIds: string[], branchId?: string) {
    if (branchId) assertUserBranchAccess(branchIds, branchId);
    const branch = branchId ? branchId : { in: branchIds };
    const [batches, unsettled] = await Promise.all([
      db.settlementBatch.findMany({
        where: { branchId: branch },
        include: { lines: { orderBy: { referenceNo: 'asc' } } },
        orderBy: { statementDate: 'desc' },
        take: 50,
      }),
      db.payment.findMany({
        where: {
          method: { in: ['CARD', 'LANKA_QR', 'BANK_TRANSFER', 'CHEQUE'] },
          sale: { branchId: branch, status: { in: [...POSTED] } },
          settlementLines: { none: { status: { in: ['MATCHED', 'RESOLVED'] } } },
        },
        select: {
          id: true,
          method: true,
          verificationMode: true,
          amountMinor: true,
          referenceNo: true,
          recordedAt: true,
          sale: { select: { saleNumber: true } },
        },
        orderBy: { recordedAt: 'desc' },
        take: 200,
      }),
    ]);
    return serializeSafeJson({ batches, unsettledPayments: unsettled });
  }

  async createSettlement(params: {
    db: TenantPrismaClient;
    branchIds: string[];
    actorUserId: string;
    input: CreateSettlementBatchInput;
  }) {
    const { input, db } = params;
    assertUserBranchAccess(params.branchIds, input.branchId);
    const batch = await db.$transaction(async (tx) => {
      const lockKey = `settlement:${input.branchId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const replay = await tx.settlementBatch.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { lines: true },
      });
      if (replay) {
        if (replay.batchRef !== input.batchRef || replay.lines.length !== input.lines.length) {
          throw new ConflictException({
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'This request key was used for a different statement',
          });
        }
        return replay;
      }
      if (await tx.settlementBatch.findUnique({ where: { batchRef: input.batchRef } })) {
        throw new ConflictException({
          code: 'SETTLEMENT_REF_EXISTS',
          message: `Statement "${input.batchRef}" is already recorded`,
        });
      }
      const total = input.lines.reduce((sum, l) => sum + BigInt(l.amountMinor), 0n);
      if (BigInt(input.feeMinor) > total) {
        throw new BadRequestException({
          code: 'FEE_EXCEEDS_SETTLEMENT',
          message: 'Provider fee cannot exceed the settlement total',
        });
      }
      const candidates = await tx.payment.findMany({
        where: {
          method: input.method,
          referenceNo: { in: input.lines.map((l) => l.referenceNo) },
          sale: { branchId: input.branchId, status: { in: [...POSTED] } },
          settlementLines: { none: { status: { in: ['MATCHED', 'RESOLVED'] } } },
        },
        orderBy: { recordedAt: 'asc' },
      });
      const used = new Set<string>();
      const lines = input.lines.map((line) => {
        const same = candidates.filter((p) => p.referenceNo === line.referenceNo && !used.has(p.id));
        const exact = same.find((p) => p.amountMinor === BigInt(line.amountMinor));
        const payment = exact ?? same[0];
        if (payment) used.add(payment.id);
        return {
          referenceNo: line.referenceNo,
          amountMinor: BigInt(line.amountMinor),
          paymentId: payment?.id,
          status: exact
            ? ('MATCHED' as const)
            : payment
              ? ('AMOUNT_MISMATCH' as const)
              : ('UNMATCHED' as const),
        };
      });
      const created = await tx.settlementBatch.create({
        data: {
          idempotencyKey: input.idempotencyKey,
          batchRef: input.batchRef,
          branchId: input.branchId,
          method: input.method,
          statementDate: new Date(input.statementDate),
          feeMinor: BigInt(input.feeMinor),
          createdById: params.actorUserId,
          lines: { create: lines },
        },
        include: { lines: true },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'SETTLEMENT.RECORDED',
          entityType: 'SettlementBatch',
          entityId: created.id,
          metadata: {
            batchRef: created.batchRef,
            exceptions: lines.filter((l) => l.status !== 'MATCHED').length,
          },
        },
      });
      return created;
    });
    return serializeSafeJson(batch);
  }

  async resolveSettlementLine(params: {
    db: TenantPrismaClient;
    branchIds: string[];
    actorUserId: string;
    lineId: string;
    input: ResolveSettlementLineInput;
  }) {
    const line = await params.db.settlementLine.findUnique({
      where: { id: params.lineId },
      include: { batch: true },
    });
    if (!line) {
      throw new NotFoundException({
        code: 'SETTLEMENT_LINE_NOT_FOUND',
        message: 'Settlement line not found',
      });
    }
    assertUserBranchAccess(params.branchIds, line.batch.branchId);
    return params.db.$transaction(async (tx) => {
      const changed = await tx.settlementLine.updateMany({
        where: { id: line.id, status: { in: ['AMOUNT_MISMATCH', 'UNMATCHED'] } },
        data: {
          status: 'RESOLVED',
          resolutionNote: params.input.note,
          resolvedById: params.actorUserId,
          resolvedAt: new Date(),
        },
      });
      if (changed.count === 0) {
        throw new ConflictException({
          code: 'SETTLEMENT_LINE_CLOSED',
          message: 'This line is already matched or resolved',
        });
      }
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'SETTLEMENT.EXCEPTION_RESOLVED',
          entityType: 'SettlementLine',
          entityId: line.id,
          metadata: { previousStatus: line.status, note: params.input.note },
        },
      });
      return { id: line.id, status: 'RESOLVED' };
    });
  }
}
