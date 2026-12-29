import { z } from 'zod';

const id = z.string().uuid();
const minor = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const updateVariantSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    sellingPriceMinor: minor.optional(),
    minSellingPriceMinor: minor.nullable().optional(),
    reorderLevelDecimal: z
      .string()
      .regex(/^\d{1,14}(\.\d{1,4})?$/, 'Enter a quantity with up to 4 decimals')
      .optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export const createScheduledPriceSchema = z
  .object({
    variantId: id,
    branchId: id.optional(),
    priceMinor: minor,
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime().optional(),
    reason: z.string().trim().max(200).optional(),
  })
  .strict()
  .refine((v) => !v.endsAt || new Date(v.endsAt) > new Date(v.startsAt), {
    message: 'The end must be after the start',
    path: ['endsAt'],
  });

export const DOCUMENT_TYPES = ['INVOICE', 'QUOTATION', 'DELIVERY_NOTE'] as const;

export const updateDocumentTemplateSchema = z
  .object({
    title: z.string().trim().min(2).max(60),
    headerText: z.string().trim().max(400).nullable(),
    termsText: z.string().trim().max(2000).nullable(),
    footerText: z.string().trim().max(400).nullable(),
    showTaxNumber: z.boolean(),
    showSignature: z.boolean(),
    useSequence: z.boolean(),
    prefix: z
      .string()
      .trim()
      .regex(/^[A-Z0-9/-]{1,12}$/, 'Use capital letters, digits, / or -'),
    nextNumber: z.number().int().min(1).max(999_999_999),
  })
  .strict();

export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;
export type CreateScheduledPriceInput = z.infer<typeof createScheduledPriceSchema>;
export type DocumentTypeCode = (typeof DOCUMENT_TYPES)[number];
export type UpdateDocumentTemplateInput = z.infer<typeof updateDocumentTemplateSchema>;
