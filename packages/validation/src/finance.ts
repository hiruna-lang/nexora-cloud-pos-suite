import { z } from 'zod';

// Tenant finance contracts (POS-19 to POS-22 and POS-27).
const id = z.string().uuid();
const positiveMinor = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

export const decideExpenseSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    note: z.string().trim().min(3).max(300).optional(),
  })
  .strict()
  .refine((v) => v.decision === 'APPROVED' || v.note, {
    message: 'A rejection needs a reason',
    path: ['note'],
  });

export const createRecurringExpenseSchema = z
  .object({
    branchId: id,
    category: z.string().trim().min(2).max(80),
    description: z.string().trim().min(3).max(300),
    amountMinor: positiveMinor,
    dayOfMonth: z.number().int().min(1).max(28),
  })
  .strict();

export const generateRecurringExpensesSchema = z
  .object({
    branchId: id,
    periodKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM'),
  })
  .strict();

export const REPORT_DIMENSIONS = [
  'day',
  'month',
  'branch',
  'cashier',
  'category',
  'product',
] as const;
export const REPORT_METRICS = [
  'invoiceCount',
  'quantity',
  'netSalesMinor',
  'taxMinor',
  'discountMinor',
  'cogsMinor',
  'grossProfitMinor',
] as const;

export const reportDefinitionSchema = z
  .object({
    dimensions: z.array(z.enum(REPORT_DIMENSIONS)).min(1).max(3),
    metrics: z.array(z.enum(REPORT_METRICS)).min(1).max(REPORT_METRICS.length),
    branchId: id.optional(),
    from: z.string().datetime(),
    to: z.string().datetime(),
    limit: z.number().int().min(1).max(1000).default(200),
  })
  .strict()
  .refine((v) => new Set(v.dimensions).size === v.dimensions.length, {
    message: 'Dimensions must be unique',
    path: ['dimensions'],
  })
  .refine((v) => new Set(v.metrics).size === v.metrics.length, {
    message: 'Metrics must be unique',
    path: ['metrics'],
  });

export const saveReportSchema = z
  .object({ name: z.string().trim().min(3).max(80), definition: reportDefinitionSchema })
  .strict();

export const createSettlementBatchSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    branchId: id,
    batchRef: z.string().trim().min(3).max(80),
    method: z.enum(['CARD', 'LANKA_QR', 'BANK_TRANSFER', 'CHEQUE']),
    statementDate: z.string().datetime(),
    feeMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
    lines: z
      .array(
        z.object({ referenceNo: z.string().trim().min(1).max(80), amountMinor: positiveMinor }).strict(),
      )
      .min(1)
      .max(500),
  })
  .strict();

export const resolveSettlementLineSchema = z
  .object({ note: z.string().trim().min(5).max(300) })
  .strict();

export type DecideExpenseInput = z.infer<typeof decideExpenseSchema>;
export type CreateRecurringExpenseInput = z.infer<typeof createRecurringExpenseSchema>;
export type GenerateRecurringExpensesInput = z.infer<typeof generateRecurringExpensesSchema>;
export type ReportDimension = (typeof REPORT_DIMENSIONS)[number];
export type ReportMetric = (typeof REPORT_METRICS)[number];
export type ReportDefinitionInput = z.infer<typeof reportDefinitionSchema>;
export type SaveReportInput = z.infer<typeof saveReportSchema>;
export type CreateSettlementBatchInput = z.infer<typeof createSettlementBatchSchema>;
export type ResolveSettlementLineInput = z.infer<typeof resolveSettlementLineSchema>;
