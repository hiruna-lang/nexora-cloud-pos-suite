import { PRODUCT_EDITION_CODES } from '@nexora/types';
import { z } from 'zod';

// Super Admin commercial contracts (SA-09 to SA-17).
const id = z.string().uuid();
const minor = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const billingPeriod = z.enum(['MONTHLY', 'ANNUAL']);
const limit = z.number().int().min(1).max(1000);
const idempotencyKey = z.string().trim().min(8).max(128);

export const addOfferingPriceSchema = z
  .object({
    billingPeriod,
    setupFeeMinor: minor.default(0),
    recurringFeeMinor: minor,
    effectiveFrom: z.string().datetime().optional(),
  })
  .strict();

export const createOfferingSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9-]{2,39}$/, 'Use 3-40 letters, digits or hyphens'),
    kind: z.enum(['PLAN', 'ADD_ON']),
    name: z.string().trim().min(3).max(120),
    description: z.string().trim().min(5).max(600),
    productEditionCode: z.enum(PRODUCT_EDITION_CODES).optional(),
    includedModules: z.array(z.string().trim().min(3).max(80)).max(80).optional(),
    branchLimit: limit.optional(),
    terminalLimit: limit.optional(),
    userLimit: limit.optional(),
    prices: z.array(addOfferingPriceSchema).min(1).max(2),
  })
  .strict()
  .refine((v) => v.kind === 'ADD_ON' || v.productEditionCode, {
    message: 'A plan must belong to a product edition',
    path: ['productEditionCode'],
  })
  .refine((v) => new Set(v.prices.map((p) => p.billingPeriod)).size === v.prices.length, {
    message: 'Provide at most one starting price per billing period',
    path: ['prices'],
  });

export const updateOfferingSchema = z
  .object({
    name: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().min(5).max(600).optional(),
    isPublic: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const updateLeadSchema = z
  .object({
    status: z.enum(['NEW', 'CONTACTED', 'TRIAL_PROVISIONED', 'CONVERTED', 'CLOSED']).optional(),
    assignedToId: id.nullable().optional(),
    followUpAt: z.string().datetime().nullable().optional(),
  })
  .strict();

export const addLeadActivitySchema = z
  .object({
    type: z.enum(['CALL', 'EMAIL', 'MEETING', 'NOTE']),
    note: z.string().trim().min(3).max(1000),
  })
  .strict();

export const createCommercialQuotationSchema = z
  .object({
    clientId: id.optional(),
    leadId: id.optional(),
    planOfferingId: id,
    billingPeriod,
    addOns: z
      .array(z.object({ offeringId: id, quantity: z.number().int().min(1).max(500) }).strict())
      .max(20)
      .default([]),
    extraLines: z
      .array(
        z
          .object({
            kind: z.enum(['SETUP', 'HARDWARE', 'SERVICE']),
            description: z.string().trim().min(3).max(200),
            quantity: z.number().int().min(1).max(1000),
            unitPriceMinor: minor,
          })
          .strict(),
      )
      .max(50)
      .default([]),
    discountMinor: minor.default(0),
    validUntil: z.string().datetime(),
    notes: z.string().trim().max(1000).optional(),
    revisesQuotationId: id.optional(),
  })
  .strict()
  .refine((v) => Boolean(v.clientId) !== Boolean(v.leadId), {
    message: 'Quote either a client or a lead',
    path: ['clientId'],
  });

export const acceptCommercialQuotationSchema = z
  .object({
    clientId: id.optional(),
    contractRef: z.string().trim().min(3).max(80),
    effectiveFrom: z.string().datetime(),
    signedAt: z.string().datetime().optional(),
    documentUrl: z.string().trim().url().startsWith('https://').max(500).optional(),
    termsSummary: z.string().trim().max(1000).optional(),
  })
  .strict();

export const renewSubscriptionSchema = z
  .object({ expectedRenewalDate: z.string().datetime() })
  .strict();

export const changeSubscriptionPlanSchema = z
  .object({ offeringId: id, billingPeriod, reason: z.string().trim().min(3).max(300) })
  .strict();

export const cancelSubscriptionSchema = z
  .object({ reason: z.string().trim().min(5).max(300) })
  .strict();

export const createNexoraCreditSchema = z
  .object({
    amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    reason: z.string().trim().min(5).max(300),
    idempotencyKey,
  })
  .strict();

export type AddOfferingPriceInput = z.infer<typeof addOfferingPriceSchema>;
export type CreateOfferingInput = z.infer<typeof createOfferingSchema>;
export type UpdateOfferingInput = z.infer<typeof updateOfferingSchema>;
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>;
export type AddLeadActivityInput = z.infer<typeof addLeadActivitySchema>;
export type CreateCommercialQuotationInput = z.infer<typeof createCommercialQuotationSchema>;
export type AcceptCommercialQuotationInput = z.infer<typeof acceptCommercialQuotationSchema>;
export type RenewSubscriptionInput = z.infer<typeof renewSubscriptionSchema>;
export type ChangeSubscriptionPlanInput = z.infer<typeof changeSubscriptionPlanSchema>;
export type CancelSubscriptionInput = z.infer<typeof cancelSubscriptionSchema>;
export type CreateNexoraCreditInput = z.infer<typeof createNexoraCreditSchema>;
