export const PRODUCT_EDITION_CODES = [
  'restaurant',
  'retail',
  'fashion',
  'supermarket',
  'hardware',
  'mobile',
  'wholesale',
  'bakery',
  'cafe',
  'salon',
  'pharmacy',
  'auto-parts',
  'bookshop',
  'cosmetics',
  'clinic',
] as const;

export type ProductEditionCode = (typeof PRODUCT_EDITION_CODES)[number];

export type ProductReadinessStatus =
  | 'PLANNED'
  | 'IN_DEVELOPMENT'
  | 'TESTING'
  | 'AVAILABLE';

export type TenantEnvironment = 'PRODUCTION' | 'DEMO' | 'HEALTHCARE';

export type ClientStatus =
  | 'PROSPECT'
  | 'TRIAL'
  | 'DEVELOPMENT'
  | 'TESTING'
  | 'ACTIVE'
  | 'RENEWAL_DUE'
  | 'GRACE_PERIOD'
  | 'SUSPENDED'
  | 'CANCELLED';

export type FeatureModuleCode =
  | 'core.pos'
  | 'core.catalogue'
  | 'core.inventory'
  | 'core.purchasing'
  | 'core.customers'
  | 'core.shifts'
  | 'core.returns'
  | 'core.expenses'
  | 'core.reports'
  | 'core.printing'
  | 'restaurant.tables'
  | 'restaurant.kot'
  | 'restaurant.kds'
  | 'restaurant.recipes'
  | 'retail.promotions'
  | 'fashion.variants'
  | 'supermarket.weighted_barcodes'
  | 'supermarket.fefo'
  | 'hardware.quotations'
  | 'mobile.imei'
  | 'mobile.repairs'
  | 'wholesale.orders'
  | 'bakery.production'
  | 'bakery.custom_orders'
  | 'cafe.counter_queue'
  | 'salon.appointments'
  | 'salon.commissions'
  | 'pharmacy.batches'
  | 'pharmacy.prescriptions'
  | 'auto_parts.fitment'
  | 'bookshop.isbn'
  | 'bookshop.consignment'
  | 'cosmetics.testers'
  | 'clinic.patients'
  | 'clinic.encounters'
  | 'clinic.dispensary';

export type PaymentMethod =
  | 'CASH'
  | 'CARD'
  | 'BANK_TRANSFER'
  | 'LANKA_QR'
  | 'CREDIT'
  | 'CHEQUE'
  | 'GIFT_VOUCHER'
  | 'STORE_CREDIT';

/**
 * Distinguishes cash / manually recorded external payments from
 * electronically verified gateway transactions.
 */
export type PaymentVerificationMode =
  | 'CASH_DRAWER'
  | 'MANUAL_EXTERNAL'
  | 'ACCOUNT_LEDGER'
  | 'VERIFIED_GATEWAY';

export type SaleStatus = 'HELD' | 'COMPLETED' | 'VOIDED' | 'PARTIALLY_RETURNED' | 'FULLY_RETURNED';

export type StockMovementType =
  | 'OPENING'
  | 'GRN'
  | 'SALE'
  | 'SALE_RETURN'
  | 'SUPPLIER_RETURN'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'ADJUSTMENT'
  | 'WASTAGE'
  | 'RECIPE_CONSUMPTION';

export type RegisterShiftStatus = 'OPEN' | 'CLOSED';

export type RestaurantOrderType = 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';

export type RestaurantTableStatus = 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'CLEANING';

export type KitchenStation = 'KITCHEN' | 'BAR' | 'DESSERT' | 'COLD_PREP';

export type KitchenTicketStatus = 'PENDING' | 'PREPARING' | 'READY' | 'SERVED' | 'CANCELLED';

export type IngredientDeductionPolicy = 'ON_SALE' | 'ON_KITCHEN_PREP' | 'MANUAL_ONLY';

export interface TenantContext {
  tenantId: string;
  subdomain: string;
  businessName: string;
  environment: TenantEnvironment;
  productEditionCode: ProductEditionCode;
  enabledModules: FeatureModuleCode[];
  currencyCode: string;
  timezone: string;
  databaseRef: string;
  isDemo: boolean;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  roles: string[];
  permissions: string[];
  branchIds: string[];
  mfaVerified: boolean;
  sessionId: string;
  tenantId: string;
  supportGrantId?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const SRI_LANKA_DEFAULTS = {
  currencyCode: 'LKR',
  currencyMinorDigits: 2,
  timezone: 'Asia/Colombo',
  locale: 'en-LK',
  dateFormat: 'DD/MM/YYYY',
  countryCallingCode: '+94',
} as const;
