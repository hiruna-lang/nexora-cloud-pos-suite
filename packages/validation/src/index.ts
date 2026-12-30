import { PRODUCT_EDITION_CODES } from '@nexora/types';
import { z } from 'zod';

export * from './commercial';
export * from './finance';
export * from './catalogue';

export const uuidSchema = z.string().uuid();

export const positiveDecimalStringSchema = z
  .string()
  .trim()
  .regex(/^\d+(?:\.\d{1,4})?$/, 'Must be a valid decimal quantity with up to 4 decimals')
  .refine((v) => Number(v) > 0, 'Quantity must be greater than zero');

export const nonNegativeMinorSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const sriLankaPhoneSchema = z
  .string()
  .trim()
  .regex(/^(?:\+94|0)?[1-9]\d{8}$/, 'Invalid Sri Lankan telephone number');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(120).optional(),
  sortBy: z.string().trim().max(64).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

// --- Authentication ---
export const loginSchema = z
  .object({
    email: z.string().trim().email().max(160),
    password: z.string().min(8).max(128),
    mfaCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'MFA code must be 6 digits')
      .optional(),
  })
  .strict();

export const cashierPinUnlockSchema = z
  .object({
    terminalId: uuidSchema,
    pin: z
      .string()
      .trim()
      .regex(/^\d{4,8}$/, 'Cashier PIN must be 4 to 8 digits'),
  })
  .strict();

// --- Product Catalogue ---
export const createProductSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().max(1000).optional(),
    categoryId: uuidSchema.optional(),
    brandId: uuidSchema.optional(),
    unitOfMeasureId: uuidSchema,
    taxRuleId: uuidSchema.optional(),
    itemType: z.enum(['STOCK', 'NON_STOCK', 'SERVICE', 'COMPOSITE']).default('STOCK'),
    trackBatches: z.boolean().default(false),
    trackSerials: z.boolean().default(false),
    trackExpiry: z.boolean().default(false),
    kitchenStation: z.enum(['KITCHEN', 'BAR', 'DESSERT', 'COLD_PREP']).optional(),
    variants: z
      .array(
        z
          .object({
            sku: z.string().trim().min(1).max(64),
            name: z.string().trim().min(1).max(160),
            barcodes: z.array(z.string().trim().min(3).max(64)).max(10).default([]),
            costMinor: nonNegativeMinorSchema,
            sellingPriceMinor: nonNegativeMinorSchema,
            wholesalePriceMinor: nonNegativeMinorSchema.optional(),
            minSellingPriceMinor: nonNegativeMinorSchema.optional(),
            reorderLevelDecimal: z
              .string()
              .regex(/^\d+(?:\.\d{1,4})?$/)
              .default('0'),
            attributes: z.record(z.string(), z.string()).default({}),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

// --- Purchasing & GRN ---
export const receiveGrnSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    supplierId: uuidSchema,
    warehouseId: uuidSchema,
    purchaseOrderId: uuidSchema.optional(),
    supplierInvoiceRef: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(500).optional(),
    lines: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            quantityDecimal: positiveDecimalStringSchema,
            unitCostMinor: nonNegativeMinorSchema,
            batchNumber: z.string().trim().max(64).optional(),
            expiryDate: z.string().datetime().optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

// --- Stock Adjustments ---
export const stockAdjustmentSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    warehouseId: uuidSchema,
    variantId: uuidSchema,
    quantityDeltaDecimal: z
      .string()
      .trim()
      .regex(/^-?\d+(?:\.\d{1,4})?$/, 'Must be a valid signed decimal')
      .refine((v) => Number(v) !== 0, 'Adjustment delta cannot be zero'),
    reason: z.string().trim().min(3).max(300),
    movementType: z.enum(['ADJUSTMENT', 'WASTAGE', 'OPENING']).default('ADJUSTMENT'),
  })
  .strict();

// --- Cash Register Shifts ---
export const openShiftSchema = z
  .object({
    branchId: uuidSchema,
    terminalId: uuidSchema,
    openingFloatMinor: nonNegativeMinorSchema,
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const shiftCashMovementSchema = z
  .object({
    type: z.enum(['CASH_IN', 'CASH_OUT', 'CASH_DROP', 'PETTY_EXPENSE']),
    amountMinor: z.number().int().positive(),
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

export const closeShiftSchema = z
  .object({
    actualCashMinor: nonNegativeMinorSchema,
    notes: z.string().trim().max(500).optional(),
    managerApproval: z
      .object({
        managerEmail: z.string().trim().email(),
        passwordOrPin: z.string().min(4).max(128),
      })
      .strict()
      .optional(),
  })
  .strict();

// --- Sales & Checkout ---
export const discountInputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('NONE') }).strict(),
  z.object({ type: z.literal('FIXED_MINOR'), amountMinor: nonNegativeMinorSchema }).strict(),
  z.object({ type: z.literal('PERCENT_BPS'), rateBps: z.number().int().min(0).max(10_000) }).strict(),
]);

export const paymentInputSchema = z
  .object({
    method: z.enum([
      'CASH',
      'CARD',
      'BANK_TRANSFER',
      'LANKA_QR',
      'CREDIT',
      'CHEQUE',
      'GIFT_VOUCHER',
      'STORE_CREDIT',
    ]),
    amountMinor: z.number().int().positive(),
    tenderedMinor: nonNegativeMinorSchema.optional(),
    referenceNo: z.string().trim().max(80).optional(),
    voucherCode: z.string().trim().max(64).optional(),
  })
  .strict();

export const checkoutSaleSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    branchId: uuidSchema,
    warehouseId: uuidSchema,
    terminalId: uuidSchema,
    registerShiftId: uuidSchema,
    customerId: uuidSchema.optional(),
    restaurantOrderId: uuidSchema.optional(),
    couponCode: z.string().trim().max(40).optional(),
    applyPromotions: z.boolean().optional(),
    redeemLoyaltyPoints: z.number().int().min(0).optional(),
    salesRepId: uuidSchema.optional(),
    commissionRateBps: z.number().int().min(0).max(5000).optional(),
    holdOnly: z.boolean().default(false),
    /** The held bill this checkout replaces */
    resumesHeldSaleId: uuidSchema.optional(),
    notes: z.string().trim().max(500).optional(),
    invoiceDiscount: discountInputSchema.default({ type: 'NONE' }),
    serviceChargeBps: z.number().int().min(0).max(5000).default(0),
    cashRoundingUnitMinor: z.number().int().min(0).max(1000).default(0),
    lines: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            quantityDecimal: positiveDecimalStringSchema,
            overrideUnitPriceMinor: nonNegativeMinorSchema.optional(),
            discount: discountInputSchema.default({ type: 'NONE' }),
            notes: z.string().trim().max(250).optional(),
          })
          .strict(),
      )
      .min(1),
    payments: z.array(paymentInputSchema).default([]),
  })
  .strict();

/** The part of a checkout that decides its price */
export const quoteSaleSchema = checkoutSaleSchema.pick({
  branchId: true,
  restaurantOrderId: true,
  customerId: true,
  couponCode: true,
  applyPromotions: true,
  invoiceDiscount: true,
  serviceChargeBps: true,
  cashRoundingUnitMinor: true,
  lines: true,
});

// --- Returns & Refunds ---
export const createReturnSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    originalSaleId: uuidSchema,
    warehouseId: uuidSchema,
    registerShiftId: uuidSchema.optional(),
    reason: z.string().trim().min(3).max(300),
    refundMethod: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'STORE_CREDIT']),
    lines: z
      .array(
        z
          .object({
            saleLineId: uuidSchema,
            quantityDecimal: positiveDecimalStringSchema,
            disposition: z.enum(['RESTOCKABLE', 'DAMAGED']),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

// --- Restaurant POS ---
export const createRestaurantOrderSchema = z
  .object({
    branchId: uuidSchema,
    orderType: z.enum(['DINE_IN', 'TAKEAWAY', 'DELIVERY']),
    tableId: uuidSchema.optional(),
    guestCount: z.number().int().min(1).max(100).default(1),
    notes: z.string().trim().max(500).optional(),
    items: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            quantityDecimal: positiveDecimalStringSchema,
            courseNo: z.number().int().min(1).max(10).default(1),
            preparationNotes: z.string().trim().max(250).optional(),
            modifierIds: z.array(uuidSchema).default([]),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const addRestaurantOrderItemsSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    items: createRestaurantOrderSchema.shape.items,
  })
  .strict();

export const dispatchKotSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    notes: z.string().trim().max(250).optional(),
  })
  .strict();

export const updateKotStatusSchema = z
  .object({
    status: z.enum(['PREPARING', 'READY', 'SERVED', 'CANCELLED']),
    cancellationReason: z.string().trim().max(250).optional(),
  })
  .strict();

export const transferTableSchema = z
  .object({
    targetTableId: uuidSchema,
    expectedVersion: z.number().int().min(1),
  })
  .strict();

export const splitRestaurantBillSchema = z
  .object({
    mode: z.enum(['BY_ITEMS', 'BY_EQUAL_PARTS']),
    partCount: z.number().int().min(2).max(20).optional(),
    itemSplits: z
      .array(
        z
          .object({
            orderItemId: uuidSchema,
            quantityDecimal: positiveDecimalStringSchema,
          })
          .strict(),
      )
      .optional(),
  })
  .strict();

export const mergeRestaurantOrdersSchema = z
  .object({
    sourceOrderId: uuidSchema,
    targetOrderId: uuidSchema,
    sourceExpectedVersion: z.number().int().min(1),
    targetExpectedVersion: z.number().int().min(1),
  })
  .strict();

export const createReservationSchema = z
  .object({
    branchId: uuidSchema,
    tableId: uuidSchema,
    guestName: z.string().trim().min(2).max(120),
    guestPhone: sriLankaPhoneSchema,
    partySize: z.number().int().min(1).max(50),
    reservedFrom: z.string().datetime(),
    reservedTo: z.string().datetime(),
    allowWaitlist: z.boolean().optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const updateReservationStatusSchema = z
  .object({
    status: z.enum(['CONFIRMED', 'SEATED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']),
  })
  .strict();

export const managerApprovalSchema = z
  .object({
    managerEmail: z.string().trim().email(),
    passwordOrPin: z.string().min(4).max(128),
    action: z.string().trim().min(3).max(80),
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

export const upsertPrinterProfileSchema = z
  .object({
    branchId: uuidSchema,
    name: z.string().trim().min(2).max(100),
    role: z.enum(['RECEIPT', 'KITCHEN', 'BAR', 'DESSERT', 'A4_INVOICE']),
    station: z.enum(['KITCHEN', 'BAR', 'DESSERT', 'COLD_PREP']).optional(),
    paperWidth: z.enum(['58mm', '80mm', 'A4']).default('80mm'),
    connectionType: z
      .enum(['BROWSER', 'LOCAL_BRIDGE_ESCPOS', 'LOCAL_BRIDGE_RASTER'])
      .default('BROWSER'),
    bridgeUrl: z
      .string()
      .trim()
      .url()
      .refine((u) => {
        if (!URL.canParse(u)) return false;
        const url = new URL(u);
        return url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)
          && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash;
      }, {
        message: 'Local print bridge URL must bind to 127.0.0.1 or localhost only',
      })
      .default('http://127.0.0.1:9100'),
    deviceTarget: z.string().trim().max(120).optional(),
    copies: z.number().int().min(1).max(5).default(1),
    openCashDrawer: z.boolean().default(false),
  })
  .strict();

export const updateTenantSettingsSchema = z
  .object({
    businessName: z.string().trim().min(2).max(160).optional(),
    address: z.string().trim().min(3).max(400).optional(),
    phone: sriLankaPhoneSchema.optional(),
    taxRegistrationNo: z.string().trim().max(64).optional(),
    invoicePrefix: z.string().trim().min(2).max(16).optional(),
    receiptFooter: z.string().trim().max(400).optional(),
    receiptPaperWidth: z.enum(['58mm', '80mm']).optional(),
    defaultLocale: z.enum(['en-LK', 'si-LK', 'ta-LK']).optional(),
    defaultServiceChargeBps: z.number().int().min(0).max(5000).optional(),
    cashRoundingUnitMinor: z.number().int().min(0).max(1000).optional(),
    managerApprovalDiscountBps: z.number().int().min(0).max(10000).optional(),
    allowNegativeStock: z.boolean().optional(),
    ingredientDeductionPolicy: z.enum(['ON_SALE', 'ON_KITCHEN_PREP', 'MANUAL_ONLY']).optional(),
    loyaltyEarnPerMinor: z.number().int().min(100).max(1_000_000).optional(),
    cashVarianceToleranceMinor: z.number().int().min(0).max(10_000_000).optional(),
  })
  .strict();

export const updateBranchConfigSchema = z
  .object({
    name: z.string().trim().min(2).max(140).optional(),
    address: z.string().trim().min(3).max(400).optional(),
    phone: sriLankaPhoneSchema.optional(),
    operatingHours: z.string().trim().max(160).optional(),
    receiptHeader: z.string().trim().max(400).optional(),
    receiptFooter: z.string().trim().max(400).optional(),
    serviceChargeBps: z.number().int().min(0).max(5000).nullable().optional(),
  })
  .strict();

// --- STEP 3 Universal Core Schemas ---
export const createPurchaseOrderSchema = z
  .object({
    supplierId: uuidSchema,
    notes: z.string().trim().max(400).optional(),
    lines: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            orderedQtyDecimal: positiveDecimalStringSchema,
            unitCostMinor: nonNegativeMinorSchema,
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const createStockTransferSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    fromWarehouseId: uuidSchema,
    toWarehouseId: uuidSchema,
    notes: z.string().trim().max(400).optional(),
    lines: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            quantityDecimal: positiveDecimalStringSchema,
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const createStockCountSchema = z
  .object({
    warehouseId: uuidSchema,
    countType: z.enum(['FULL', 'CYCLE']).default('CYCLE'),
    notes: z.string().trim().max(400).optional(),
    lines: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            countedQtyDecimal: z.string().trim().regex(/^\d+(?:\.\d{1,4})?$/),
            notes: z.string().trim().max(250).optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const createExpenseSchema = z
  .object({
    branchId: uuidSchema,
    category: z.string().trim().min(2).max(80),
    description: z.string().trim().min(3).max(300),
    amountMinor: z.number().int().positive(),
    paidFromCash: z.boolean().default(true),
    registerShiftId: uuidSchema.optional(),
    isReimbursable: z.boolean().optional(),
    attachmentRef: z.string().trim().max(120).optional(),
  })
  .strict();

export const createTenantUserSchema = z
  .object({
    email: z.string().trim().email().max(160),
    fullName: z.string().trim().min(2).max(120),
    phone: sriLankaPhoneSchema.optional(),
    password: z.string().min(8).max(128),
    cashierPin: z.string().regex(/^\d{4,8}$/).optional(),
    roleCodes: z.array(z.string().trim().min(2)).min(1),
    branchIds: z.array(uuidSchema).min(1),
  })
  .strict();

export const recordAccountPaymentSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    amountMinor: z.number().int().positive(),
    method: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'LANKA_QR', 'CHEQUE']),
    saleId: uuidSchema.optional(),
    referenceNo: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const createSupplierSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
    contactName: z.string().trim().max(120).optional(),
    phone: sriLankaPhoneSchema,
    email: z.string().trim().email().max(160).optional(),
    address: z.string().trim().max(400).optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const updateRolePermissionsSchema = z
  .object({
    permissions: z.array(z.string().trim().min(3).max(80)).min(1),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(8).max(128),
    newPassword: z.string().min(8).max(128),
  })
  .strict();

export const adminResetPasswordSchema = z
  .object({
    newPassword: z.string().min(8).max(128),
  })
  .strict();

// --- Control Plane & Demo Portal ---
export const createClientSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    businessName: z.string().trim().min(2).max(160),
    businessCategory: z.string().trim().min(2).max(100),
    registrationNumber: z.string().trim().max(64).optional(),
    contactName: z.string().trim().min(2).max(120),
    contactEmail: z.string().trim().email().max(160),
    contactPhone: sriLankaPhoneSchema,
    address: z.string().trim().min(4).max(400),
    productEditionCode: z.enum(PRODUCT_EDITION_CODES),
    subdomain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/, 'Invalid subdomain format'),
    branchLimit: z.number().int().min(1).max(200).default(1),
    terminalLimit: z.number().int().min(1).max(500).default(2),
    setupFeeMinor: nonNegativeMinorSchema.default(0),
    annualFeeMinor: nonNegativeMinorSchema.default(0),
  })
  .strict();

export const requestPrivateTrialSchema = z
  .object({
    businessName: z.string().trim().min(2).max(160),
    contactName: z.string().trim().min(2).max(120),
    contactEmail: z.string().trim().email().max(160),
    contactPhone: sriLankaPhoneSchema,
    productEditionCode: z.enum(PRODUCT_EDITION_CODES),
    durationDays: z.number().int().min(1).max(30).default(7),
    marketingOptIn: z.boolean(),
    consentAccepted: z.literal(true, {
      errorMap: () => ({ message: 'Explicit privacy consent is required' }),
    }),
  })
  .strict();

export const requestSupportAccessGrantSchema = z
  .object({
    clientId: uuidSchema,
    supportTicketId: uuidSchema,
    reason: z.string().trim().min(10).max(500),
    accessLevel: z.enum(['READ_ONLY', 'LIMITED_WRITE']).default('READ_ONLY'),
    durationMinutes: z.number().int().min(15).max(240).default(60),
  })
  .strict();

export const updateProductEditionSchema = z
  .object({
    readinessStatus: z.enum(['PLANNED', 'IN_DEVELOPMENT', 'TESTING', 'AVAILABLE']).optional(),
    demoPublished: z.boolean().optional(),
    setupFeeMinor: nonNegativeMinorSchema.optional(),
    annualFeeMinor: nonNegativeMinorSchema.optional(),
    supportedVersion: z.string().trim().regex(/^\d+\.\d+\.\d+$/).optional(),
    shortDescription: z.string().trim().min(10).max(400).optional(),
    defaultModules: z.array(z.string().trim().min(3).max(80)).min(1).optional(),
  })
  .strict();

export const provisionProductClientSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    businessName: z.string().trim().min(2).max(160),
    businessCategory: z.string().trim().min(2).max(100),
    contactName: z.string().trim().min(2).max(120),
    contactEmail: z.string().trim().email().max(160),
    contactPhone: sriLankaPhoneSchema,
    address: z.string().trim().min(4).max(400),
    subdomain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/, 'Invalid subdomain format (lowercase letters, digits, hyphens)'),
    enabledModules: z.array(z.string().trim().min(3).max(80)).min(1),
    branchLimit: z.number().int().min(1).max(200).default(1),
    terminalLimit: z.number().int().min(1).max(500).default(2),
    userLimit: z.number().int().min(1).max(500).default(15),
    setupFeeMinor: nonNegativeMinorSchema.default(0),
    annualFeeMinor: nonNegativeMinorSchema.default(0),
    adminFullName: z.string().trim().min(2).max(120),
    adminEmail: z.string().trim().email().max(160),
    adminPassword: z.string().min(8).max(128),
    cashierPin: z.string().regex(/^\d{4,8}$/, 'Cashier PIN must be 4-8 digits').default('1234'),
  })
  .strict();

export const updateClientOnboardingSchema = z
  .object({
    onboardingStep: z.number().int().min(1).max(13).optional(),
    status: z
      .enum([
        'PROSPECT',
        'TRIAL',
        'DEVELOPMENT',
        'TESTING',
        'ACTIVE',
        'RENEWAL_DUE',
        'GRACE_PERIOD',
        'SUSPENDED',
        'CANCELLED',
      ])
      .optional(),
    branchLimit: z.number().int().min(1).max(200).optional(),
    terminalLimit: z.number().int().min(1).max(500).optional(),
    userLimit: z.number().int().min(1).max(1000).optional(),
    softwareVersion: z.string().trim().regex(/^\d+\.\d+\.\d+$/).optional(),
    hardwareNotes: z.string().trim().max(400).optional(),
    onboardingDraftJson: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const createSubscriptionSchema = z
  .object({
    clientId: uuidSchema,
    planName: z.string().trim().min(3).max(120),
    setupFeeMinor: nonNegativeMinorSchema.default(0),
    annualHostingMinor: nonNegativeMinorSchema.default(0),
    annualMaintMinor: nonNegativeMinorSchema.default(0),
    customisationMinor: nonNegativeMinorSchema.default(0),
    hardwareMinor: nonNegativeMinorSchema.default(0),
    startDate: z.string().datetime(),
    expiryDate: z.string().datetime(),
    renewalDate: z.string().datetime(),
    gracePeriodDays: z.number().int().min(0).max(90).default(14),
  })
  .strict();

export const createContractSchema = z
  .object({
    clientId: uuidSchema,
    contractRef: z.string().trim().min(3).max(80),
    documentUrl: z.string().trim().url().max(500).optional(),
    signedAt: z.string().datetime().optional(),
    effectiveFrom: z.string().datetime(),
    effectiveTo: z.string().datetime().optional(),
    termsSummary: z.string().trim().max(1000).optional(),
  })
  .strict();

export const createNexoraInvoiceSchema = z
  .object({
    clientId: uuidSchema,
    description: z.string().trim().min(3).max(300),
    amountMinor: z.number().int().positive(),
    dueDate: z.string().datetime(),
  })
  .strict();

export const recordNexoraPaymentSchema = z
  .object({
    amountMinor: z.number().int().positive(),
    method: z.enum(['BANK_TRANSFER', 'CASH', 'CHEQUE', 'CARD', 'LANKA_QR']),
    referenceNo: z.string().trim().max(80).optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict();

export const upsertServerNodeSchema = z
  .object({
    hostname: z.string().trim().min(3).max(120),
    ipAddress: z.string().trim().min(7).max(64),
    provider: z.string().trim().min(2).max(80).default('Hostinger VPS'),
    tier: z.string().trim().min(2).max(40).default('KVM 1'),
    environment: z.enum(['PRODUCTION', 'DEMO', 'HEALTHCARE']).default('PRODUCTION'),
    cpuPercent: z.number().min(0).max(100),
    memoryPercent: z.number().min(0).max(100),
    storagePercent: z.number().min(0).max(100),
    activeDbConns: z.number().int().min(0).max(10000),
    isHealthy: z.boolean().default(true),
  })
  .strict();

export const recordBackupJobSchema = z
  .object({
    clientId: uuidSchema.optional(),
    scope: z.enum(['CONTROL_PLANE', 'TENANT_DB']),
    storageTarget: z.string().trim().min(5).max(300),
    isEncrypted: z.literal(true),
    checksumSha256: z.string().trim().regex(/^[a-f0-9]{64}$/i).optional(),
    sizeBytes: z.number().int().nonnegative().optional(),
    status: z.enum(['RUNNING', 'VERIFIED', 'FAILED']).default('RUNNING'),
    errorSummary: z.string().trim().max(400).optional(),
  })
  .strict()
  .refine(v => (v.scope === 'TENANT_DB') === Boolean(v.clientId), 'Tenant backups require a client, control plane backups exclude clients')
  .refine(v => v.status !== 'VERIFIED' || Boolean(v.checksumSha256 && v.sizeBytes), 'Verified artifacts require a checksum and positive byte count');

export const createSoftwareReleaseSchema = z
  .object({
    version: z.string().trim().regex(/^\d+\.\d+\.\d+$/, 'Semantic version required (e.g. 0.2.0)'),
    productEditionCode: z.enum(PRODUCT_EDITION_CODES).optional(),
    gitTag: z.string().trim().min(2).max(80),
    releaseNotes: z.string().trim().min(5).max(2000),
    migrationTag: z.string().trim().max(120).optional(),
  })
  .strict();

export const createSupportTicketSchema = z
  .object({
    clientId: uuidSchema,
    subject: z.string().trim().min(3).max(180),
    description: z.string().trim().min(5).max(2000),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  })
  .strict();

export const updateSupportTicketSchema = z
  .object({
    status: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING_CLIENT', 'RESOLVED', 'CLOSED']),
  })
  .strict();

export const approveSupportAccessGrantSchema = z
  .object({
    clientApprovedBy: z.string().trim().min(2).max(140),
  })
  .strict();

export const createAdminUserSchema = z
  .object({
    email: z.string().trim().email().max(160),
    fullName: z.string().trim().min(2).max(120),
    password: z.string().min(10).max(128),
    role: z.enum(['NEXORA_SUPER_ADMIN', 'NEXORA_SUPPORT_ENGINEER']).default('NEXORA_SUPPORT_ENGINEER'),
  })
  .strict();

export const createPrivateTrialSchema = z
  .object({
    businessName: z.string().trim().min(2).max(160),
    contactName: z.string().trim().min(2).max(120),
    contactEmail: z.string().trim().email().max(160),
    contactPhone: sriLankaPhoneSchema,
    productEditionCode: z.enum(PRODUCT_EDITION_CODES),
    subdomain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/, 'Invalid subdomain format')
      .optional(),
    enabledModules: z.array(z.string().trim().min(3).max(80)).min(1).max(60).optional(),
    demoEmail: z.string().trim().email().max(160).optional(),
    demoPassword: z.string().min(10).max(128).optional(),
    cashierPin: z.string().trim().regex(/^\d{4,6}$/, 'Cashier PIN must be 4-6 digits').optional(),
    durationDays: z.number().int().min(1).max(30).default(7),
    maxRecords: z.number().int().min(100).max(50000).default(5000),
    leadId: uuidSchema.optional(),
  })
  .strict();

export const extendDemoSchema = z
  .object({
    additionalDays: z.number().int().min(1).max(30),
  })
  .strict();

export const convertTrialToClientSchema = z
  .object({
    subdomain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/, 'Invalid subdomain format'),
    businessCategory: z.string().trim().min(2).max(100),
    address: z.string().trim().min(4).max(400),
    branchLimit: z.number().int().min(1).max(200).default(1),
    terminalLimit: z.number().int().min(1).max(500).default(2),
    setupFeeMinor: nonNegativeMinorSchema.default(0),
    annualFeeMinor: nonNegativeMinorSchema.default(0),
    adminEmail: z.string().trim().email().max(160).optional(),
    adminPassword: z.string().min(10).max(128).optional(),
    cashierPin: z.string().trim().regex(/^\d{4,6}$/, 'Cashier PIN must be 4-6 digits').optional(),
  })
  .strict();

// --- Product 02 (Retail) & Product 03 (Fashion) Schemas ---
export const createPromotionSchema = z
  .object({
    code: z.string().trim().min(2).max(40),
    name: z.string().trim().min(2).max(140),
    type: z.enum(['FIXED_AMOUNT', 'PERCENTAGE', 'QUANTITY_TIER', 'BUNDLE', 'BOGO']),
    priority: z.number().int().min(1).max(1000).default(100),
    stackable: z.boolean().default(false),
    couponCode: z.string().trim().min(3).max(40).optional(),
    discountMinor: nonNegativeMinorSchema.optional(),
    discountBps: z.number().int().min(0).max(10000).optional(),
    minQtyDecimal: positiveDecimalStringSchema.optional(),
    buyQty: z.number().int().min(1).max(100).optional(),
    getQty: z.number().int().min(1).max(100).optional(),
    targetCategoryId: uuidSchema.optional(),
    targetVariantId: uuidSchema.optional(),
    startsAt: z.string().datetime().optional(),
    endsAt: z.string().datetime().optional(),
  })
  .strict();

export const evaluatePromotionsSchema = z
  .object({
    branchId: uuidSchema.optional(),
    customerId: uuidSchema.optional(),
    couponCode: z.string().trim().max(40).optional(),
    lines: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            quantityDecimal: positiveDecimalStringSchema,
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const issueGiftVoucherSchema = z
  .object({
    amountMinor: z.number().int().positive(),
    customerId: uuidSchema.optional(),
    expiresAt: z.string().datetime().optional(),
  })
  .strict();

export const redeemGiftVoucherSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    code: z.string().trim().min(4).max(64),
    amountMinor: z.number().int().positive(),
  })
  .strict();

export const adjustLoyaltyPointsSchema = z
  .object({
    customerId: uuidSchema,
    pointsDelta: z.number().int().refine((v) => v !== 0, 'Points delta cannot be zero'),
    reason: z.string().trim().min(3).max(240),
    saleId: uuidSchema.optional(),
  })
  .strict();

export const setCustomerPriceSchema = z
  .object({
    customerId: uuidSchema,
    variantId: uuidSchema,
    priceMinor: nonNegativeMinorSchema,
  })
  .strict();

export const productImportMappingSchema = z
  .object({
    nameColumn: z.string().trim().min(1),
    skuColumn: z.string().trim().min(1),
    barcodeColumn: z.string().trim().optional(),
    costColumn: z.string().trim().min(1),
    sellingPriceColumn: z.string().trim().min(1),
    wholesalePriceColumn: z.string().trim().optional(),
    openingStockColumn: z.string().trim().optional(),
    sizeColumn: z.string().trim().optional(),
    colourColumn: z.string().trim().optional(),
  })
  .strict();

export const previewProductImportSchema = z
  .object({
    csvContent: z.string().min(5).max(2_000_000).optional(),
    xlsxBase64: z.string().min(20).max(7_000_000).optional(),
    mapping: productImportMappingSchema,
  })
  .strict()
  .refine((d) => Boolean(d.csvContent || d.xlsxBase64), {
    message: 'Provide either csvContent or xlsxBase64 spreadsheet payload',
  });

export const commitProductImportSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    warehouseId: uuidSchema,
    unitOfMeasureId: uuidSchema,
    categoryId: uuidSchema.optional(),
    csvContent: z.string().min(5).max(2_000_000).optional(),
    xlsxBase64: z.string().min(20).max(7_000_000).optional(),
    mapping: productImportMappingSchema,
  })
  .strict()
  .refine((d) => Boolean(d.csvContent || d.xlsxBase64), {
    message: 'Provide either csvContent or xlsxBase64 spreadsheet payload',
  });

export const barcodeLabelRequestSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            copies: z.number().int().min(1).max(100).default(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const createFashionCollectionSchema = z
  .object({
    code: z.string().trim().min(2).max(40),
    name: z.string().trim().min(2).max(120),
    season: z.string().trim().min(2).max(80),
    markdownBps: z.number().int().min(0).max(9000).default(0),
    isClearance: z.boolean().default(false),
  })
  .strict();

export const createFashionStyleMatrixSchema = z
  .object({
    styleName: z.string().trim().min(2).max(160),
    skuPrefix: z.string().trim().min(2).max(24),
    brandName: z.string().trim().min(2).max(80).optional(),
    collectionId: uuidSchema.optional(),
    categoryId: uuidSchema.optional(),
    unitOfMeasureId: uuidSchema,
    warehouseId: uuidSchema,
    style: z.string().trim().max(64).optional(),
    material: z.string().trim().max(64).optional(),
    costMinor: nonNegativeMinorSchema,
    sellingPriceMinor: nonNegativeMinorSchema,
    sizes: z.array(z.string().trim().min(1).max(20)).min(1).max(20),
    colours: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
    openingQtyPerVariant: z.string().trim().regex(/^\d+(?:\.\d{1,4})?$/).default('0'),
  })
  .strict();

export const processVariantExchangeSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    originalSaleId: uuidSchema,
    returnedSaleLineId: uuidSchema,
    replacementVariantId: uuidSchema,
    warehouseId: uuidSchema,
    quantityDecimal: positiveDecimalStringSchema,
    settlementMethod: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'LANKA_QR', 'STORE_CREDIT']),
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

export const createProductReservationSchema = z
  .object({
    branchId: uuidSchema,
    warehouseId: uuidSchema,
    variantId: uuidSchema,
    customerId: uuidSchema,
    quantityDecimal: positiveDecimalStringSchema,
    depositMinor: nonNegativeMinorSchema.default(0),
    holdDays: z.number().int().min(1).max(90).default(7),
  })
  .strict();

export const recordSalesCommissionSchema = z
  .object({
    saleId: uuidSchema,
    staffUserId: uuidSchema,
    rateBps: z.number().int().min(1).max(5000),
  })
  .strict();

export const settleProductReservationSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    paymentMethod: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'LANKA_QR', 'STORE_CREDIT']),
    balancePaidMinor: nonNegativeMinorSchema,
    referenceNo: z.string().trim().max(80).optional(),
  })
  .strict();

// --- Product 04 (Supermarket) Schemas ---
export const scaleBarcodeConfigSchema = z
  .object({
    weightPrefix: z.string().regex(/^\d{2}$/).default('20'),
    pricePrefix: z.string().regex(/^\d{2}$/).default('21'),
    itemDigits: z.number().int().min(4).max(6).default(5),
    valueDigits: z.number().int().min(4).max(6).default(5),
    weightDecimals: z.number().int().min(1).max(4).default(3),
    priceDecimals: z.number().int().min(0).max(2).default(2),
  })
  .strict();

export const configureSupermarketProductSchema = z
  .object({
    pluCode: z.string().trim().min(3).max(16).optional(),
    isWeighted: z.boolean().optional(),
    department: z.string().trim().min(2).max(80).optional(),
    packUnitCount: z.number().int().min(2).max(1000).nullable().optional(),
    trackBatches: z.boolean().optional(),
    trackExpiry: z.boolean().optional(),
  })
  .strict();

export const supermarketFefoDeductSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    warehouseId: uuidSchema,
    variantId: uuidSchema,
    quantityDecimal: positiveDecimalStringSchema,
    referenceId: z.string().trim().max(120).optional(),
  })
  .strict();

export const recordShrinkageSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    warehouseId: uuidSchema,
    variantId: uuidSchema,
    batchId: uuidSchema.optional(),
    category: z.enum(['DAMAGED', 'EXPIRED', 'THEFT', 'SPOILAGE', 'COUNT_LOSS']),
    quantityDecimal: positiveDecimalStringSchema,
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

export const convertPackToUnitsSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    warehouseId: uuidSchema,
    packVariantId: uuidSchema,
    unitVariantId: uuidSchema,
    packsToOpenDecimal: positiveDecimalStringSchema,
    unitsPerPack: z.number().int().min(2).max(10000),
  })
  .strict();

// --- Product 05 (Hardware) & Product 07 (Wholesale) Reusable Trade Schemas ---
export const createProjectAccountSchema = z
  .object({
    customerId: uuidSchema,
    projectName: z.string().trim().min(2).max(160),
    siteAddress: z.string().trim().max(400).optional(),
    creditLimitMinor: nonNegativeMinorSchema.default(0),
  })
  .strict();

export const upsertPriceTierSchema = z
  .object({
    variantId: uuidSchema,
    tierName: z.string().trim().min(2).max(80),
    minQtyDecimal: positiveDecimalStringSchema,
    unitPriceMinor: nonNegativeMinorSchema,
    isTradeOnly: z.boolean().default(false),
  })
  .strict();

export const createQuotationSchema = z
  .object({
    branchId: uuidSchema,
    customerId: uuidSchema,
    projectAccountId: uuidSchema.optional(),
    validDays: z.number().int().min(1).max(180).default(14),
    notes: z.string().trim().max(500).optional(),
    lines: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            quantityDecimal: positiveDecimalStringSchema,
            unitCode: z.string().trim().min(1).max(16).default('EA'),
            conversionFactorDecimal: positiveDecimalStringSchema.default('1'),
            overrideUnitPriceMinor: nonNegativeMinorSchema.optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const convertQuotationSchema = z
  .object({
    warehouseId: uuidSchema,
    customerPoRef: z.string().trim().max(80).optional(),
    salesRepId: uuidSchema.optional(),
    deliveryDate: z.string().datetime().optional(),
    routeLabel: z.string().trim().max(120).optional(),
    reserveStock: z.boolean().default(true),
  })
  .strict();

export const createSalesOrderSchema = z
  .object({
    branchId: uuidSchema,
    warehouseId: uuidSchema,
    customerId: uuidSchema,
    projectAccountId: uuidSchema.optional(),
    quotationId: uuidSchema.optional(),
    customerPoRef: z.string().trim().max(80).optional(),
    salesRepId: uuidSchema.optional(),
    reserveStock: z.boolean().default(true),
    deliveryDate: z.string().datetime().optional(),
    routeLabel: z.string().trim().max(120).optional(),
    notes: z.string().trim().max(500).optional(),
    lines: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            quantityDecimal: positiveDecimalStringSchema,
            unitCode: z.string().trim().min(1).max(16).default('EA'),
            conversionFactorDecimal: positiveDecimalStringSchema.default('1'),
            overrideUnitPriceMinor: nonNegativeMinorSchema.optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const dispatchDeliveryNoteSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    salesOrderId: uuidSchema,
    vehicleRef: z.string().trim().max(80).optional(),
    driverName: z.string().trim().max(120).optional(),
    lines: z
      .array(
        z
          .object({
            salesOrderLineId: uuidSchema,
            quantityDecimal: positiveDecimalStringSchema,
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const invoiceDeliveryNoteSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    deliveryNoteId: uuidSchema,
    terminalId: uuidSchema,
    registerShiftId: uuidSchema,
    applyAdvanceId: uuidSchema.optional(),
    payments: z.array(paymentInputSchema).default([]),
    commissionRateBps: z.number().int().min(0).max(5000).optional(),
  })
  .strict();

export const recordChequeSchema = z
  .object({
    customerId: uuidSchema,
    saleId: uuidSchema.optional(),
    bankName: z.string().trim().min(2).max(120),
    chequeNumber: z.string().trim().min(3).max(40),
    amountMinor: z.number().int().positive(),
    chequeDate: z.string().datetime(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const recordCustomerAdvanceSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    customerId: uuidSchema,
    projectAccountId: uuidSchema.optional(),
    amountMinor: z.number().int().positive(),
    method: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'LANKA_QR', 'CHEQUE']),
    referenceNo: z.string().trim().max(80).optional(),
  })
  .strict();

export const createWarrantyRecordSchema = z
  .object({
    saleId: uuidSchema,
    variantId: uuidSchema,
    customerId: uuidSchema.optional(),
    serialOrRef: z.string().trim().max(80).optional(),
    durationMonths: z.number().int().min(1).max(120).default(12),
    claimNotes: z.string().trim().max(400).optional(),
  })
  .strict();

// --- PRODUCT 06: MOBILE & ELECTRONICS POS ---
export const receiveSerialisedDeviceSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    warehouseId: uuidSchema,
    variantId: uuidSchema,
    serialNumber: z.string().trim().min(6).max(64),
    imeiTwo: z.string().trim().min(6).max(64).optional(),
    condition: z
      .enum(['BRAND_NEW', 'OPEN_BOX', 'USED_EXCELLENT', 'USED_GOOD', 'USED_FAIR', 'FOR_PARTS'])
      .default('BRAND_NEW'),
    supplierId: uuidSchema.optional(),
    purchaseCostMinor: nonNegativeMinorSchema,
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const sellSerialisedDeviceSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    branchId: uuidSchema,
    warehouseId: uuidSchema,
    terminalId: uuidSchema,
    registerShiftId: uuidSchema,
    serialId: uuidSchema,
    customerId: uuidSchema.optional(),
    overrideSellingPriceMinor: nonNegativeMinorSchema.optional(),
    warrantyMonths: z.number().int().min(0).max(120).default(12),
    createInstallmentPlan: z
      .object({
        downPaymentMinor: nonNegativeMinorSchema,
        installmentCount: z.number().int().min(2).max(60),
        nextDueDate: z.string().datetime(),
      })
      .strict()
      .optional(),
    payments: z.array(paymentInputSchema).default([]),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const createTradeInSchema = z
  .object({
    branchId: uuidSchema,
    warehouseId: uuidSchema,
    customerId: uuidSchema,
    deviceBrand: z.string().trim().min(2).max(80),
    deviceModel: z.string().trim().min(2).max(120),
    serialOrImei: z.string().trim().min(6).max(64),
    condition: z.enum(['OPEN_BOX', 'USED_EXCELLENT', 'USED_GOOD', 'USED_FAIR', 'FOR_PARTS']),
    appraisedValueMinor: z.number().int().positive(),
    appliedSaleId: uuidSchema.optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const recordInstallmentPaymentSchema = z
  .object({
    amountMinor: z.number().int().positive(),
    nextDueDate: z.string().datetime().optional(),
  })
  .strict();

export const createRepairJobCardSchema = z
  .object({
    branchId: uuidSchema,
    warehouseId: uuidSchema,
    customerId: uuidSchema,
    deviceBrand: z.string().trim().min(2).max(80),
    deviceModel: z.string().trim().min(2).max(120),
    serialOrImei: z.string().trim().min(4).max(64).optional(),
    conditionAtIntake: z.string().trim().min(3).max(400),
    reportedProblem: z.string().trim().min(3).max(500),
    technicianId: uuidSchema.optional(),
    advanceDepositMinor: nonNegativeMinorSchema.default(0),
  })
  .strict();

export const updateRepairJobCardSchema = z
  .object({
    technicianId: uuidSchema.optional(),
    diagnosisNotes: z.string().trim().max(800).optional(),
    estimatedChargeMinor: nonNegativeMinorSchema.optional(),
    laborChargeMinor: nonNegativeMinorSchema.optional(),
    status: z
      .enum([
        'RECEIVED',
        'DIAGNOSING',
        'QUOTED',
        'APPROVED',
        'IN_REPAIR',
        'READY_FOR_COLLECTION',
        'COLLECTED',
        'CANCELLED',
      ])
      .optional(),
    collectedByName: z.string().trim().max(120).optional(),
    additionalPaymentMinor: nonNegativeMinorSchema.optional(),
  })
  .strict();

export const consumeRepairPartSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    variantId: uuidSchema,
    quantityDecimal: positiveDecimalStringSchema,
    unitChargeMinor: nonNegativeMinorSchema,
  })
  .strict();

export const warrantyClaimSchema = z
  .object({
    claimNotes: z.string().trim().min(3).max(400),
    replacementSerialId: uuidSchema.optional(),
    status: z.enum(['CLAIMED', 'REPLACED', 'EXPIRED']).default('CLAIMED'),
  })
  .strict();

// --- PRODUCT 12: AUTO PARTS POS ---
export const upsertAutoPartSpecSchema = z
  .object({
    productId: uuidSchema,
    oemNumber: z.string().trim().min(2).max(80),
    manufacturerCode: z.string().trim().max(80).optional(),
    alternativeNumbers: z.array(z.string().trim().min(2).max(80)).max(30).default([]),
    grade: z.enum(['GENUINE_OEM', 'OEM_EQUIVALENT', 'AFTERMARKET']).default('AFTERMARKET'),
    shelfBin: z.string().trim().max(40).optional(),
    hasCoreExchange: z.boolean().default(false),
    coreDepositMinor: nonNegativeMinorSchema.default(0),
  })
  .strict();

export const autoPartSearchSchema = z.object({
  query: z.string().trim().min(1).max(160).optional(),
  make: z.string().trim().min(1).max(60).optional(),
  model: z.string().trim().min(1).max(80).optional(),
  engineCode: z.string().trim().min(1).max(60).optional(),
  grade: upsertAutoPartSpecSchema.shape.grade.removeDefault().optional(),
  year: z.string().regex(/^\d{4}$/).refine(y => Number(y) >= 1950 && Number(y) <= 2040).optional(),
}).strict();

export const addVehicleFitmentSchema = z
  .object({
    autoPartSpecId: uuidSchema,
    make: z.string().trim().min(2).max(60),
    model: z.string().trim().min(1).max(80),
    yearFrom: z.number().int().min(1950).max(2040),
    yearTo: z.number().int().min(1950).max(2040),
    engineCode: z.string().trim().max(60).optional(),
    verifiedSource: z.string().trim().min(3).max(160),
  })
  .strict();

export const createCoreExchangeSchema = z
  .object({
    saleId: uuidSchema.optional(),
    customerId: uuidSchema,
    variantId: uuidSchema,
    depositMinor: z.number().int().positive(),
  })
  .strict();

// --- PRODUCT 13: BOOKSHOP POS ---
export const upsertBookMetadataSchema = z
  .object({
    productId: uuidSchema,
    isbn10: z.string().trim().max(20).optional(),
    isbn13: z.string().trim().max(20).optional(),
    author: z.string().trim().min(2).max(160),
    publisher: z.string().trim().min(2).max(160),
    edition: z.string().trim().max(60).optional(),
    publicationYear: z.number().int().min(1800).max(2040).optional(),
    language: z.string().trim().min(2).max(40).default('English'),
    genre: z.string().trim().max(80).optional(),
    subject: z.string().trim().max(80).optional(),
    schoolGrade: z.string().trim().max(40).optional(),
    isStationery: z.boolean().default(false),
  })
  .strict();

export const createSchoolBooklistSchema = z
  .object({
    code: z.string().trim().min(2).max(40),
    name: z.string().trim().min(2).max(160),
    schoolName: z.string().trim().max(160).optional(),
    schoolGrade: z.string().trim().min(1).max(40),
    academicYear: z.string().trim().min(4).max(16),
    items: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            quantity: z.number().int().min(1).max(500).default(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const receiveConsignmentStockSchema = z
  .object({
    supplierId: uuidSchema,
    warehouseId: uuidSchema,
    variantId: uuidSchema,
    quantityDecimal: positiveDecimalStringSchema,
    unitCostMinor: nonNegativeMinorSchema,
  })
  .strict();

export const consignmentActionSchema = z
  .object({
    quantityDecimal: positiveDecimalStringSchema,
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

// --- PRODUCT 14: COSMETICS POS ---
export const upsertCosmeticsSpecSchema = z
  .object({
    productId: uuidSchema,
    shadeName: z.string().trim().max(80).optional(),
    shadeHex: z
      .string()
      .trim()
      .regex(/^#[0-9A-Fa-f]{6}$/, 'Shade hex must be #RRGGBB')
      .optional(),
    fragranceFamily: z.string().trim().max(80).optional(),
    skinType: z.string().trim().max(80).optional(),
    paoMonths: z.number().int().min(1).max(60).optional(),
    packSizeLabel: z.string().trim().max(60).optional(),
  })
  .strict();

export const transferToTesterStockSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    warehouseId: uuidSchema,
    variantId: uuidSchema,
    stockKind: z.enum(['TESTER', 'SAMPLE']).default('TESTER'),
    quantityDecimal: positiveDecimalStringSchema,
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const consumeTesterStockSchema = z
  .object({
    warehouseId: uuidSchema,
    variantId: uuidSchema,
    stockKind: z.enum(['TESTER', 'SAMPLE']).default('TESTER'),
    quantityDecimal: positiveDecimalStringSchema,
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const upsertCustomerBeautyProfileSchema = z
  .object({
    customerId: uuidSchema,
    /** The customer agreed to these preferences being stored */
    consentConfirmed: z.literal(true),
    skinType: z.string().trim().max(80).optional(),
    preferredShades: z.array(z.string().trim().max(60)).max(20).default([]),
    preferredBrands: z.array(z.string().trim().max(80)).max(20).default([]),
    allergiesOrSensitivities: z.string().trim().max(400).optional(),
    assignedConsultantId: uuidSchema.optional(),
  })
  .strict();

// --- PRODUCT 08: BAKERY POS ---
export const executeProductionBatchSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    branchId: uuidSchema,
    warehouseId: uuidSchema,
    finishedVariantId: uuidSchema,
    plannedQtyDecimal: positiveDecimalStringSchema,
    actualQtyDecimal: positiveDecimalStringSchema,
    lossQtyDecimal: z.string().trim().regex(/^\d+(?:\.\d{1,4})?$/).default('0'),
    shelfLifeDays: z.number().int().min(1).max(365).default(3),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const createCustomCakeOrderSchema = z
  .object({
    branchId: uuidSchema,
    customerId: uuidSchema,
    cakeDescription: z.string().trim().min(3).max(200),
    sizeLabel: z.string().trim().min(1).max(60),
    flavour: z.string().trim().min(2).max(80),
    decorationNotes: z.string().trim().max(500).optional(),
    customMessage: z.string().trim().max(200).optional(),
    collectionAt: z.string().datetime(),
    isDelivery: z.boolean().default(false),
    deliveryAddress: z.string().trim().max(300).optional(),
    totalMinor: z.number().int().positive(),
    advanceDepositMinor: nonNegativeMinorSchema.default(0),
  })
  .strict();

export const updateCustomCakeOrderSchema = z
  .object({
    status: z.enum(['PENDING', 'CONFIRMED', 'IN_PRODUCTION', 'READY', 'COLLECTED', 'CANCELLED']).optional(),
    additionalPaymentMinor: nonNegativeMinorSchema.optional(),
  })
  .strict();

// --- PRODUCT 09: CAFE & FAST FOOD POS ---
export const createCafeQueueOrderSchema = z
  .object({
    branchId: uuidSchema,
    orderType: z.enum(['DINE_IN', 'TAKEAWAY', 'DELIVERY']).default('TAKEAWAY'),
    station: z.enum(['KITCHEN', 'BAR', 'DESSERT', 'COLD_PREP']).default('BAR'),
    customerLabel: z.string().trim().max(60).optional(),
    modifiersSummary: z.string().trim().max(300).optional(),
    isPreOrder: z.boolean().default(false),
    scheduledFor: z.string().datetime().optional(),
    saleId: uuidSchema.optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const updateCafeQueueStatusSchema = z
  .object({
    status: z.enum(['PREPARING', 'READY', 'COLLECTED', 'CANCELLED']),
  })
  .strict();

export const toggleSoldOutSchema = z
  .object({
    isSoldOut: z.boolean(),
  })
  .strict();

// --- PRODUCT 10: SALON & SPA POS ---
export const upsertSalonServiceSchema = z
  .object({
    variantId: uuidSchema,
    durationMinutes: z.number().int().min(5).max(480).default(45),
    defaultCommissionBps: z.number().int().min(0).max(8000).default(1000),
    consumableVariantId: uuidSchema.optional(),
    consumableQtyDecimal: positiveDecimalStringSchema.optional(),
    staffPricingMinor: z.record(z.string(), nonNegativeMinorSchema).default({}),
  })
  .strict();

export const createSalonResourceSchema = z
  .object({
    branchId: uuidSchema,
    code: z.string().trim().min(2).max(32),
    name: z.string().trim().min(2).max(100),
    resourceType: z.enum(['CHAIR', 'ROOM', 'STATION']).default('CHAIR'),
  })
  .strict();

export const createSalonAppointmentSchema = z
  .object({
    branchId: uuidSchema,
    customerId: uuidSchema,
    resourceId: uuidSchema.optional(),
    staffUserIds: z.array(uuidSchema).min(1).max(5),
    serviceVariantIds: z.array(uuidSchema).min(1).max(10),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    isWalkIn: z.boolean().default(false),
    depositMinor: nonNegativeMinorSchema.default(0),
    cancellationPolicyNotes: z.string().trim().max(300).optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const completeSalonAppointmentSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    warehouseId: uuidSchema,
    terminalId: uuidSchema,
    registerShiftId: uuidSchema,
    tipMinor: nonNegativeMinorSchema.default(0),
    retailLines: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            quantityDecimal: positiveDecimalStringSchema,
          })
          .strict(),
      )
      .default([]),
    payments: z.array(paymentInputSchema).min(1),
  })
  .strict();

export const createSalonPackageSchema = z
  .object({
    code: z.string().trim().min(2).max(40),
    name: z.string().trim().min(2).max(140),
    customerId: uuidSchema,
    totalSessions: z.number().int().min(1).max(100),
    priceMinor: z.number().int().positive(),
    expiresAt: z.string().datetime().optional(),
  })
  .strict();

// --- PRODUCTS 11 (PHARMACY) & 15 (CLINIC — FICTIONAL DEV MODE ONLY) ---
export const upsertMedicineSpecSchema = z
  .object({
    productId: uuidSchema,
    genericName: z.string().trim().min(2).max(160),
    brandName: z.string().trim().min(2).max(160),
    strength: z.string().trim().min(1).max(60),
    dosageForm: z.string().trim().min(2).max(60),
    manufacturer: z.string().trim().min(2).max(140),
    nmraRegistrationRef: z.string().trim().max(80).optional(),
    scheduleClass: z
      .enum(['OTC', 'SCHEDULE_I', 'SCHEDULE_II', 'SCHEDULE_IIB', 'SCHEDULE_III', 'CONTROLLED'])
      .default('OTC'),
    packSize: z.number().int().min(1).max(1000).default(10),
    stripsPerBox: z.number().int().min(1).max(200).default(10),
    maxRetailPriceMinor: nonNegativeMinorSchema.optional(),
    requiresPrescription: z.boolean().default(false),
  })
  .strict();

export const registerClinicPatientSchema = z
  .object({
    fullName: z.string().trim().min(2).max(160),
    dateOfBirth: z.string().datetime().optional(),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']).optional(),
    phone: sriLankaPhoneSchema,
    address: z.string().trim().max(300).optional(),
    allergies: z.string().trim().max(500).optional(),
    medicalHistory: z.string().trim().max(1000).optional(),
    pdpaConsentRecorded: z.boolean().default(true),
    confirmFictionalDevRecord: z.literal(true),
  })
  .strict();

export const createClinicAppointmentSchema = z
  .object({
    branchId: uuidSchema,
    patientId: uuidSchema,
    doctorUserId: uuidSchema,
    scheduledAt: z.string().datetime(),
    isWalkIn: z.boolean().default(false),
  })
  .strict();

export const createClinicalEncounterSchema = z
  .object({
    patientId: uuidSchema,
    appointmentId: uuidSchema.optional(),
    chiefComplaint: z.string().trim().min(3).max(500),
    vitalsJson: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
    clinicalNotes: z.string().trim().min(3).max(4000),
    doctorDiagnosis: z.string().trim().max(500).optional(),
    investigationNotes: z.string().trim().max(1000).optional(),
    followUpInstructions: z.string().trim().max(1000).optional(),
    referralNotes: z.string().trim().max(1000).optional(),
    signImmediately: z.boolean().default(false),
  })
  .strict();

export const amendClinicalEncounterSchema = z
  .object({
    reason: z.string().trim().min(3).max(300),
    amendmentNote: z.string().trim().min(3).max(2000),
  })
  .strict();

export const createPrescriptionSchema = z
  .object({
    patientId: uuidSchema.optional(),
    patientRefSnapshot: z.string().trim().max(80).optional(),
    prescriberName: z.string().trim().min(2).max(160),
    prescriberSlmcRef: z.string().trim().max(60).optional(),
    encounterId: uuidSchema.optional(),
    approveImmediately: z.boolean().default(false),
    items: z
      .array(
        z
          .object({
            variantId: uuidSchema,
            doseInstructions: z.string().trim().min(2).max(300),
            frequency: z.string().trim().min(1).max(80),
            durationDays: z.number().int().min(1).max(365).default(5),
            route: z.string().trim().min(2).max(60).default('Oral'),
            prescribedQtyDecimal: positiveDecimalStringSchema,
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const dispenseMedicineSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    warehouseId: uuidSchema,
    prescriptionId: uuidSchema.optional(),
    prescriptionItemId: uuidSchema.optional(),
    variantId: uuidSchema,
    quantityDecimal: positiveDecimalStringSchema,
    pharmacistRegRef: z.string().trim().max(60).optional(),
    dosageLabelText: z.string().trim().min(3).max(400),
  })
  .strict();

// --- HIRUNA ALLOCATION: SA-02..08, POS-01..09, SERVICE & SANDBOX CONTRACTS ---
export const clientLifecycleTransitionSchema = z
  .object({
    targetStatus: z.enum(['DEVELOPMENT', 'TESTING', 'ACTIVE', 'SUSPENDED', 'CANCELLED']),
    reason: z.string().trim().min(5).max(400),
  })
  .strict();

export const validateModuleCombinationSchema = z
  .object({
    editionCode: z.enum(PRODUCT_EDITION_CODES),
    environment: z.enum(['PRODUCTION', 'DEMO', 'HEALTHCARE']),
    modules: z.array(z.string().trim().min(3).max(80)).min(1),
  })
  .strict();

export const publishClientConfigRevisionSchema = z
  .object({
    enabledModules: z.array(z.string().trim().min(3).max(80)).min(1),
    branchLimit: z.number().int().min(1).max(200),
    terminalLimit: z.number().int().min(1).max(500),
    userLimit: z.number().int().min(1).max(1000),
    brandingJson: z.record(z.string(), z.unknown()).default({}),
    branchDefaultsJson: z.record(z.string(), z.unknown()).default({}),
    customFieldsJson: z
      .array(
        z
          .object({
            entityType: z.enum(['CUSTOMER', 'PRODUCT', 'SALE', 'RESERVATION', 'APPOINTMENT']),
            fieldKey: z.string().trim().regex(/^[a-z][a-z0-9_]{1,40}$/),
            label: z.string().trim().min(2).max(80),
            fieldType: z.enum(['TEXT', 'NUMBER', 'BOOLEAN', 'SELECT']),
            isRequired: z.boolean().default(false),
            isVisible: z.boolean().default(true),
          })
          .strict(),
      )
      .default([]),
    changeSummary: z.string().trim().min(4).max(300),
  })
  .strict();

export const createGovernanceRequestSchema = z
  .object({
    clientId: uuidSchema,
    requestType: z.enum(['DATA_EXPORT', 'RETENTION_POLICY', 'OFFBOARDING']),
    reason: z.string().trim().min(5).max(400),
    retentionDays: z.number().int().min(30).max(3650).optional(),
  })
  .strict();

export const createBranchSchema = z
  .object({
    code: z.string().trim().min(2).max(24),
    name: z.string().trim().min(2).max(140),
    address: z.string().trim().min(3).max(400),
    phone: sriLankaPhoneSchema,
    operatingHours: z.string().trim().max(160).optional(),
  })
  .strict();

export const createTerminalSchema = z
  .object({
    code: z.string().trim().min(2).max(24),
    name: z.string().trim().min(2).max(100),
    deviceIdentifier: z.string().trim().max(120).optional(),
  })
  .strict();

export const updatePolicyRulesSchema = z
  .object({
    maxCashierDiscountBps: z.number().int().min(0).max(5000),
    maxCreditLimitMinor: nonNegativeMinorSchema,
    returnWindowDays: z.number().int().min(0).max(365),
    allowNegativeStock: z.boolean(),
    expenseApprovalThresholdMinor: nonNegativeMinorSchema,
    purchaseApprovalThresholdMinor: nonNegativeMinorSchema,
    offlineCashEnabled: z.boolean(),
    offlineMaxTxAmountMinor: nonNegativeMinorSchema,
    offlineMaxPendingCount: z.number().int().min(1).max(200),
  })
  .strict();

export const createApprovalRequestSchema = z
  .object({
    branchId: uuidSchema,
    requestType: z.enum([
      'DISCOUNT_OVERRIDE',
      'CREDIT_LIMIT',
      'RETURN_WINDOW',
      'EXPENSE',
      'PURCHASE_ORDER',
      'NEGATIVE_STOCK',
    ]),
    entityType: z.string().trim().min(2).max(60),
    entityId: z.string().trim().max(80).optional(),
    summary: z.string().trim().min(4).max(300),
    amountMinor: nonNegativeMinorSchema.default(0),
  })
  .strict();

export const reviewApprovalRequestSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    reviewNotes: z.string().trim().min(3).max(300),
  })
  .strict();

export const upsertCustomFieldSchema = z
  .object({
    entityType: z.enum(['CUSTOMER', 'PRODUCT', 'SALE', 'RESERVATION', 'APPOINTMENT']),
    fieldKey: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{1,40}$/, 'Key must be lowercase snake_case (2-41 chars)'),
    label: z.string().trim().min(2).max(80),
    fieldType: z.enum(['TEXT', 'NUMBER', 'BOOLEAN', 'SELECT']),
    options: z.array(z.string().trim().min(1).max(60)).max(25).default([]),
    isRequired: z.boolean().default(false),
    isVisible: z.boolean().default(true),
    isReportable: z.boolean().default(false),
    isActive: z.boolean().default(true),
  })
  .strict();

export const replayOfflineSyncSchema = z
  .object({
    deviceId: z.string().trim().min(4).max(120),
    transactions: z
      .array(
        z
          .object({
            clientQueueId: z.string().trim().min(8).max(128),
            idempotencyKey: z.string().trim().min(8).max(128),
            branchId: uuidSchema,
            warehouseId: uuidSchema,
            terminalId: uuidSchema,
            registerShiftId: uuidSchema,
            customerId: uuidSchema.optional(),
            recordedOfflineAt: z.string().datetime(),
            paymentMethod: z.enum([
              'CASH',
              'CARD',
              'BANK_TRANSFER',
              'LANKA_QR',
              'CREDIT',
              'CHEQUE',
              'GIFT_VOUCHER',
              'STORE_CREDIT',
            ]),
            tenderedMinor: nonNegativeMinorSchema,
            notes: z.string().trim().max(300).optional(),
            lines: z
              .array(
                z
                  .object({
                    variantId: uuidSchema,
                    quantityDecimal: positiveDecimalStringSchema,
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();

export const createAuditExportSchema = z
  .object({
    scope: z.enum(['AUDIT_LOGS', 'CONFIG_HISTORY', 'CUSTOMERS_REDACTED', 'SALES_SUMMARY']),
  })
  .strict();

export const updateRestaurantFulfillmentSchema = z
  .object({
    fulfillmentStatus: z.enum([
      'RECEIVED',
      'PACKING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'PICKED_UP',
    ]),
    deliveryAddress: z.string().trim().max(300).optional(),
    customerContact: z.string().trim().max(40).optional(),
  })
  .strict();

export const bakeryPlanRequestSchema = z
  .object({
    warehouseId: uuidSchema,
    targets: z
      .array(
        z
          .object({
            finishedVariantId: uuidSchema,
            plannedQtyDecimal: positiveDecimalStringSchema,
          })
          .strict(),
      )
      .min(1)
      .max(30),
  })
  .strict();

export const createRecurringSalonAppointmentSchema = z
  .object({
    branchId: uuidSchema,
    customerId: uuidSchema,
    resourceId: uuidSchema.optional(),
    staffUserIds: z.array(uuidSchema).min(1).max(5),
    serviceVariantIds: z.array(uuidSchema).min(1).max(10),
    firstStartsAt: z.string().datetime(),
    durationMinutes: z.number().int().min(15).max(360).default(45),
    intervalDays: z.number().int().min(1).max(90).default(7),
    occurrences: z.number().int().min(2).max(12).default(4),
    depositMinor: nonNegativeMinorSchema.default(0),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

export const updateMedicineBatchStatusSchema = z
  .object({
    isQuarantined: z.boolean().optional(),
    isRecalled: z.boolean().optional(),
    reason: z.string().trim().min(4).max(300),
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type ReceiveGrnInput = z.infer<typeof receiveGrnSchema>;
export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;
export type OpenShiftInput = z.infer<typeof openShiftSchema>;
export type ShiftCashMovementInput = z.infer<typeof shiftCashMovementSchema>;
export type CloseShiftInput = z.infer<typeof closeShiftSchema>;
export type CheckoutSaleInput = z.infer<typeof checkoutSaleSchema>;
export type QuoteSaleInput = z.infer<typeof quoteSaleSchema>;
export type CreateReturnInput = z.infer<typeof createReturnSchema>;
export type CreateRestaurantOrderInput = z.infer<typeof createRestaurantOrderSchema>;
export type AddRestaurantOrderItemsInput = z.infer<typeof addRestaurantOrderItemsSchema>;
export type DispatchKotInput = z.infer<typeof dispatchKotSchema>;
export type UpdateKotStatusInput = z.infer<typeof updateKotStatusSchema>;
export type CreateClientInput = z.infer<typeof createClientSchema>;
export type RequestPrivateTrialInput = z.infer<typeof requestPrivateTrialSchema>;
export type RequestSupportAccessGrantInput = z.infer<typeof requestSupportAccessGrantSchema>;
export type MergeRestaurantOrdersInput = z.infer<typeof mergeRestaurantOrdersSchema>;
export type CreateReservationInput = z.infer<typeof createReservationSchema>;
export type UpdateReservationStatusInput = z.infer<typeof updateReservationStatusSchema>;
export type ManagerApprovalInput = z.infer<typeof managerApprovalSchema>;
export type UpsertPrinterProfileInput = z.infer<typeof upsertPrinterProfileSchema>;
export type UpdateTenantSettingsInput = z.infer<typeof updateTenantSettingsSchema>;
export type UpdateBranchConfigInput = z.infer<typeof updateBranchConfigSchema>;
export type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderSchema>;
export type CreateStockTransferInput = z.infer<typeof createStockTransferSchema>;
export type CreateStockCountInput = z.infer<typeof createStockCountSchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type CreateTenantUserInput = z.infer<typeof createTenantUserSchema>;
export type RecordAccountPaymentInput = z.infer<typeof recordAccountPaymentSchema>;
export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;
export type UpdateRolePermissionsInput = z.infer<typeof updateRolePermissionsSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type AdminResetPasswordInput = z.infer<typeof adminResetPasswordSchema>;
export type UpdateProductEditionInput = z.infer<typeof updateProductEditionSchema>;
export type UpdateClientOnboardingInput = z.infer<typeof updateClientOnboardingSchema>;
export type CreateSubscriptionInput = z.infer<typeof createSubscriptionSchema>;
export type CreateContractInput = z.infer<typeof createContractSchema>;
export type CreateNexoraInvoiceInput = z.infer<typeof createNexoraInvoiceSchema>;
export type RecordNexoraPaymentInput = z.infer<typeof recordNexoraPaymentSchema>;
export type UpsertServerNodeInput = z.infer<typeof upsertServerNodeSchema>;
export type RecordBackupJobInput = z.infer<typeof recordBackupJobSchema>;
export type CreateSoftwareReleaseInput = z.infer<typeof createSoftwareReleaseSchema>;
export type CreateSupportTicketInput = z.infer<typeof createSupportTicketSchema>;
export type UpdateSupportTicketInput = z.infer<typeof updateSupportTicketSchema>;
export type ApproveSupportAccessGrantInput = z.infer<typeof approveSupportAccessGrantSchema>;
export type CreateAdminUserInput = z.infer<typeof createAdminUserSchema>;
export type CreatePrivateTrialInput = z.infer<typeof createPrivateTrialSchema>;
export type ExtendDemoInput = z.infer<typeof extendDemoSchema>;
export type ConvertTrialToClientInput = z.infer<typeof convertTrialToClientSchema>;
export type CreatePromotionInput = z.infer<typeof createPromotionSchema>;
export type EvaluatePromotionsInput = z.infer<typeof evaluatePromotionsSchema>;
export type IssueGiftVoucherInput = z.infer<typeof issueGiftVoucherSchema>;
export type RedeemGiftVoucherInput = z.infer<typeof redeemGiftVoucherSchema>;
export type AdjustLoyaltyPointsInput = z.infer<typeof adjustLoyaltyPointsSchema>;
export type SetCustomerPriceInput = z.infer<typeof setCustomerPriceSchema>;
export type PreviewProductImportInput = z.infer<typeof previewProductImportSchema>;
export type CommitProductImportInput = z.infer<typeof commitProductImportSchema>;
export type BarcodeLabelRequestInput = z.infer<typeof barcodeLabelRequestSchema>;
export type CreateFashionCollectionInput = z.infer<typeof createFashionCollectionSchema>;
export type CreateFashionStyleMatrixInput = z.infer<typeof createFashionStyleMatrixSchema>;
export type ProcessVariantExchangeInput = z.infer<typeof processVariantExchangeSchema>;
export type CreateProductReservationInput = z.infer<typeof createProductReservationSchema>;
export type RecordSalesCommissionInput = z.infer<typeof recordSalesCommissionSchema>;
export type SettleProductReservationInput = z.infer<typeof settleProductReservationSchema>;
export type ScaleBarcodeConfigInput = z.infer<typeof scaleBarcodeConfigSchema>;
export type ConfigureSupermarketProductInput = z.infer<typeof configureSupermarketProductSchema>;
export type SupermarketFefoDeductInput = z.infer<typeof supermarketFefoDeductSchema>;
export type RecordShrinkageInput = z.infer<typeof recordShrinkageSchema>;
export type ConvertPackToUnitsInput = z.infer<typeof convertPackToUnitsSchema>;
export type CreateProjectAccountInput = z.infer<typeof createProjectAccountSchema>;
export type UpsertPriceTierInput = z.infer<typeof upsertPriceTierSchema>;
export type CreateQuotationInput = z.infer<typeof createQuotationSchema>;
export type ConvertQuotationInput = z.infer<typeof convertQuotationSchema>;
export type CreateSalesOrderInput = z.infer<typeof createSalesOrderSchema>;
export type DispatchDeliveryNoteInput = z.infer<typeof dispatchDeliveryNoteSchema>;
export type InvoiceDeliveryNoteInput = z.infer<typeof invoiceDeliveryNoteSchema>;
export type RecordChequeInput = z.infer<typeof recordChequeSchema>;
export type RecordCustomerAdvanceInput = z.infer<typeof recordCustomerAdvanceSchema>;
export type CreateWarrantyRecordInput = z.infer<typeof createWarrantyRecordSchema>;
export type ReceiveSerialisedDeviceInput = z.infer<typeof receiveSerialisedDeviceSchema>;
export type SellSerialisedDeviceInput = z.infer<typeof sellSerialisedDeviceSchema>;
export type CreateTradeInInput = z.infer<typeof createTradeInSchema>;
export type RecordInstallmentPaymentInput = z.infer<typeof recordInstallmentPaymentSchema>;
export type CreateRepairJobCardInput = z.infer<typeof createRepairJobCardSchema>;
export type UpdateRepairJobCardInput = z.infer<typeof updateRepairJobCardSchema>;
export type ConsumeRepairPartInput = z.infer<typeof consumeRepairPartSchema>;
export type WarrantyClaimInput = z.infer<typeof warrantyClaimSchema>;
export type UpsertAutoPartSpecInput = z.infer<typeof upsertAutoPartSpecSchema>;
export type AddVehicleFitmentInput = z.infer<typeof addVehicleFitmentSchema>;
export type CreateCoreExchangeInput = z.infer<typeof createCoreExchangeSchema>;
export type UpsertBookMetadataInput = z.infer<typeof upsertBookMetadataSchema>;
export type CreateSchoolBooklistInput = z.infer<typeof createSchoolBooklistSchema>;
export type ReceiveConsignmentStockInput = z.infer<typeof receiveConsignmentStockSchema>;
export type ConsignmentActionInput = z.infer<typeof consignmentActionSchema>;
export type UpsertCosmeticsSpecInput = z.infer<typeof upsertCosmeticsSpecSchema>;
export type TransferToTesterStockInput = z.infer<typeof transferToTesterStockSchema>;
export type ConsumeTesterStockInput = z.infer<typeof consumeTesterStockSchema>;
export type UpsertCustomerBeautyProfileInput = z.infer<typeof upsertCustomerBeautyProfileSchema>;
export type ExecuteProductionBatchInput = z.infer<typeof executeProductionBatchSchema>;
export type CreateCustomCakeOrderInput = z.infer<typeof createCustomCakeOrderSchema>;
export type UpdateCustomCakeOrderInput = z.infer<typeof updateCustomCakeOrderSchema>;
export type CreateCafeQueueOrderInput = z.infer<typeof createCafeQueueOrderSchema>;
export type UpdateCafeQueueStatusInput = z.infer<typeof updateCafeQueueStatusSchema>;
export type ToggleSoldOutInput = z.infer<typeof toggleSoldOutSchema>;
export type UpsertSalonServiceInput = z.infer<typeof upsertSalonServiceSchema>;
export type CreateSalonResourceInput = z.infer<typeof createSalonResourceSchema>;
export type CreateSalonAppointmentInput = z.infer<typeof createSalonAppointmentSchema>;
export type CompleteSalonAppointmentInput = z.infer<typeof completeSalonAppointmentSchema>;
export type CreateSalonPackageInput = z.infer<typeof createSalonPackageSchema>;
export type UpsertMedicineSpecInput = z.infer<typeof upsertMedicineSpecSchema>;
export type RegisterClinicPatientInput = z.infer<typeof registerClinicPatientSchema>;
export type CreateClinicAppointmentInput = z.infer<typeof createClinicAppointmentSchema>;
export type CreateClinicalEncounterInput = z.infer<typeof createClinicalEncounterSchema>;
export type AmendClinicalEncounterInput = z.infer<typeof amendClinicalEncounterSchema>;
export type CreatePrescriptionInput = z.infer<typeof createPrescriptionSchema>;
export type DispenseMedicineInput = z.infer<typeof dispenseMedicineSchema>;
export type ClientLifecycleTransitionInput = z.infer<typeof clientLifecycleTransitionSchema>;
export type ValidateModuleCombinationInput = z.infer<typeof validateModuleCombinationSchema>;
export type PublishClientConfigRevisionInput = z.infer<typeof publishClientConfigRevisionSchema>;
export type CreateGovernanceRequestInput = z.infer<typeof createGovernanceRequestSchema>;
export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type CreateTerminalInput = z.infer<typeof createTerminalSchema>;
export type UpdatePolicyRulesInput = z.infer<typeof updatePolicyRulesSchema>;
export type CreateApprovalRequestInput = z.infer<typeof createApprovalRequestSchema>;
export type ReviewApprovalRequestInput = z.infer<typeof reviewApprovalRequestSchema>;
export type UpsertCustomFieldInput = z.infer<typeof upsertCustomFieldSchema>;
export type ReplayOfflineSyncInput = z.infer<typeof replayOfflineSyncSchema>;
export type CreateAuditExportInput = z.infer<typeof createAuditExportSchema>;
export type UpdateRestaurantFulfillmentInput = z.infer<typeof updateRestaurantFulfillmentSchema>;
export type BakeryPlanRequestInput = z.infer<typeof bakeryPlanRequestSchema>;
export type CreateRecurringSalonAppointmentInput = z.infer<typeof createRecurringSalonAppointmentSchema>;
export type UpdateMedicineBatchStatusInput = z.infer<typeof updateMedicineBatchStatusSchema>;
export type ProvisionProductClientInput = z.infer<typeof provisionProductClientSchema>;
