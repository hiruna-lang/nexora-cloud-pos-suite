import { PERMISSIONS, type PermissionCode } from '@nexora/permissions';
import type {
  FeatureModuleCode,
  ProductEditionCode,
  ProductReadinessStatus,
} from '@nexora/types';

export interface ProductNavItem {
  id: string;
  label: string;
  path: string;
  icon: string;
  requiredModule: FeatureModuleCode;
  requiredPermissions: PermissionCode[];
  group: 'OPERATIONS' | 'CATALOGUE' | 'FINANCE' | 'ADMIN';
}

export interface ProductEditionDefinition {
  code: ProductEditionCode;
  order: number;
  name: string;
  category: string;
  icon: string;
  shortDescription: string;
  keyFeatures: string[];
  readinessStatus: ProductReadinessStatus;
  demoPublished: boolean;
  requiresHealthcareBoundary: boolean;
  defaultModules: FeatureModuleCode[];
  terminology: {
    itemSingular: string;
    itemPlural: string;
    customerSingular: string;
    saleActionLabel: string;
  };
  navigation: ProductNavItem[];
}

const CORE_MODULES: FeatureModuleCode[] = [
  'core.pos',
  'core.catalogue',
  'core.inventory',
  'core.purchasing',
  'core.customers',
  'core.shifts',
  'core.returns',
  'core.expenses',
  'core.reports',
  'core.printing',
];

const CORE_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'pos',
    label: 'POS Terminal',
    path: '/pos',
    icon: 'ShoppingCart',
    requiredModule: 'core.pos',
    requiredPermissions: [PERMISSIONS.POS_SELL],
    group: 'OPERATIONS',
  },
  {
    id: 'shifts',
    label: 'Cash Register',
    path: '/shifts',
    icon: 'Wallet',
    requiredModule: 'core.shifts',
    requiredPermissions: [PERMISSIONS.SHIFT_OPEN],
    group: 'OPERATIONS',
  },
  {
    id: 'sales',
    label: 'Sales & Returns',
    path: '/sales',
    icon: 'Receipt',
    requiredModule: 'core.returns',
    requiredPermissions: [PERMISSIONS.SALES_READ],
    group: 'OPERATIONS',
  },
  {
    id: 'products',
    label: 'Products',
    path: '/products',
    icon: 'Package',
    requiredModule: 'core.catalogue',
    requiredPermissions: [PERMISSIONS.PRODUCT_READ],
    group: 'CATALOGUE',
  },
  {
    id: 'inventory',
    label: 'Inventory Ledger',
    path: '/inventory',
    icon: 'Warehouse',
    requiredModule: 'core.inventory',
    requiredPermissions: [PERMISSIONS.INVENTORY_READ],
    group: 'CATALOGUE',
  },
  {
    id: 'purchasing',
    label: 'Purchasing & GRN',
    path: '/purchasing',
    icon: 'Truck',
    requiredModule: 'core.purchasing',
    requiredPermissions: [PERMISSIONS.PURCHASING_READ],
    group: 'CATALOGUE',
  },
  {
    id: 'customers',
    label: 'Customers',
    path: '/customers',
    icon: 'Users',
    requiredModule: 'core.customers',
    requiredPermissions: [PERMISSIONS.CUSTOMER_READ],
    group: 'FINANCE',
  },
  {
    id: 'expenses',
    label: 'Expenses',
    path: '/expenses',
    icon: 'Banknote',
    requiredModule: 'core.expenses',
    requiredPermissions: [PERMISSIONS.EXPENSE_READ],
    group: 'FINANCE',
  },
  {
    id: 'finance',
    label: 'Finance & Settlement',
    path: '/finance',
    icon: 'Wallet',
    requiredModule: 'core.reports',
    requiredPermissions: [PERMISSIONS.REPORTS_READ],
    group: 'FINANCE',
  },
  {
    id: 'reports',
    label: 'Reports',
    path: '/reports',
    icon: 'BarChart3',
    requiredModule: 'core.reports',
    requiredPermissions: [PERMISSIONS.REPORTS_READ],
    group: 'FINANCE',
  },
  {
    id: 'printing',
    label: 'Printers & Queue',
    path: '/printing',
    icon: 'Printer',
    requiredModule: 'core.printing',
    requiredPermissions: [PERMISSIONS.PRINT_EXECUTE],
    group: 'ADMIN',
  },
  {
    id: 'users-audit',
    label: 'Users, MFA & Audit',
    path: '/users',
    icon: 'ShieldCheck',
    requiredModule: 'core.pos',
    requiredPermissions: [PERMISSIONS.USER_READ],
    group: 'ADMIN',
  },
  {
    id: 'offline-sync',
    label: 'Offline Sync Centre',
    path: '/offline-sync',
    icon: 'WifiOff',
    requiredModule: 'core.pos',
    requiredPermissions: [PERMISSIONS.POS_SELL],
    group: 'ADMIN',
  },
  {
    id: 'settings',
    label: 'Settings',
    path: '/settings',
    icon: 'Settings',
    requiredModule: 'core.pos',
    requiredPermissions: [PERMISSIONS.SETTINGS_READ],
    group: 'ADMIN',
  },
];

const RETAIL_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'retail-promotions',
    label: 'Promotions, Vouchers & Loyalty',
    path: '/retail/promotions',
    icon: 'Tag',
    requiredModule: 'retail.promotions',
    requiredPermissions: [PERMISSIONS.PROMOTION_MANAGE],
    group: 'FINANCE',
  },
  {
    id: 'retail-import',
    label: 'Bulk Import & Labels',
    path: '/retail/import',
    icon: 'Upload',
    requiredModule: 'core.catalogue',
    requiredPermissions: [PERMISSIONS.PRODUCT_IMPORT],
    group: 'CATALOGUE',
  },
];

const SUPERMARKET_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'supermarket-lane',
    label: 'Supermarket Lane & PLU',
    path: '/supermarket/lane',
    icon: 'ShoppingBasket',
    requiredModule: 'supermarket.weighted_barcodes',
    requiredPermissions: [PERMISSIONS.POS_SELL],
    group: 'OPERATIONS',
  },
  {
    id: 'supermarket-fefo',
    label: 'FEFO Batches, Shrinkage & Ops',
    path: '/supermarket/ops',
    icon: 'Package',
    requiredModule: 'supermarket.fefo',
    requiredPermissions: [PERMISSIONS.INVENTORY_READ],
    group: 'CATALOGUE',
  },
];

const TRADE_B2B_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'trade-orders',
    label: 'Quotations, Orders & Dispatch',
    path: '/trade/orders',
    icon: 'Truck',
    requiredModule: 'hardware.quotations',
    requiredPermissions: [PERMISSIONS.SALES_READ],
    group: 'OPERATIONS',
  },
  {
    id: 'trade-accounts',
    label: 'Projects, Tiers, Cheques & Adv.',
    path: '/trade/accounts',
    icon: 'Boxes',
    requiredModule: 'hardware.quotations',
    requiredPermissions: [PERMISSIONS.CUSTOMER_READ],
    group: 'FINANCE',
  },
];

const FASHION_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'fashion-matrix',
    label: 'Style Matrix & Collections',
    path: '/fashion/matrix',
    icon: 'Shirt',
    requiredModule: 'fashion.variants',
    requiredPermissions: [PERMISSIONS.PRODUCT_WRITE],
    group: 'CATALOGUE',
  },
  {
    id: 'fashion-exchanges',
    label: 'Exchanges, Layaway & Comm.',
    path: '/fashion/exchanges',
    icon: 'Repeat',
    requiredModule: 'fashion.variants',
    requiredPermissions: [PERMISSIONS.FASHION_EXCHANGE_WRITE],
    group: 'OPERATIONS',
  },
];

const MOBILE_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'mobile-devices',
    label: 'IMEI Devices, Trade-ins & Warranty',
    path: '/mobile/devices',
    icon: 'Smartphone',
    requiredModule: 'mobile.imei',
    requiredPermissions: [PERMISSIONS.INVENTORY_READ],
    group: 'OPERATIONS',
  },
  {
    id: 'mobile-repairs',
    label: 'Repair Job Cards & Parts',
    path: '/mobile/repairs',
    icon: 'Wrench',
    requiredModule: 'mobile.repairs',
    requiredPermissions: [PERMISSIONS.MOBILE_REPAIR_MANAGE],
    group: 'OPERATIONS',
  },
];

const AUTO_PARTS_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'auto-parts-fitment',
    label: 'OEM & Vehicle Fitment',
    path: '/auto-parts/fitment',
    icon: 'Car',
    requiredModule: 'auto_parts.fitment',
    requiredPermissions: [PERMISSIONS.PRODUCT_READ],
    group: 'CATALOGUE',
  },
];

const BOOKSHOP_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'bookshop-catalogue',
    label: 'ISBN Catalogue & Booklists',
    path: '/bookshop/catalogue',
    icon: 'BookOpen',
    requiredModule: 'bookshop.isbn',
    requiredPermissions: [PERMISSIONS.PRODUCT_READ],
    group: 'CATALOGUE',
  },
  {
    id: 'bookshop-consignment',
    label: 'Publisher Consignment',
    path: '/bookshop/consignment',
    icon: 'Boxes',
    requiredModule: 'bookshop.consignment',
    requiredPermissions: [PERMISSIONS.CONSIGNMENT_MANAGE],
    group: 'FINANCE',
  },
];

const COSMETICS_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'cosmetics-ops',
    label: 'Shades, Testers & Beauty Profiles',
    path: '/cosmetics/ops',
    icon: 'Sparkles',
    requiredModule: 'cosmetics.testers',
    requiredPermissions: [PERMISSIONS.TESTER_STOCK_MANAGE],
    group: 'CATALOGUE',
  },
];

const BAKERY_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'bakery-production',
    label: 'Production Batches & Yield',
    path: '/bakery/production',
    icon: 'Croissant',
    requiredModule: 'bakery.production',
    requiredPermissions: [PERMISSIONS.BAKERY_PRODUCTION_MANAGE],
    group: 'OPERATIONS',
  },
  {
    id: 'bakery-cakes',
    label: 'Custom Cake Orders',
    path: '/bakery/cakes',
    icon: 'CalendarClock',
    requiredModule: 'bakery.custom_orders',
    requiredPermissions: [PERMISSIONS.BAKERY_PRODUCTION_MANAGE],
    group: 'OPERATIONS',
  },
];

const CAFE_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'cafe-counter',
    label: 'Quick Counter & Order Queue',
    path: '/cafe/counter',
    icon: 'Coffee',
    requiredModule: 'cafe.counter_queue',
    requiredPermissions: [PERMISSIONS.POS_SELL],
    group: 'OPERATIONS',
  },
  {
    id: 'cafe-kds',
    label: 'Barista / Kitchen Display',
    path: '/restaurant/kds',
    icon: 'ChefHat',
    requiredModule: 'restaurant.kds',
    requiredPermissions: [PERMISSIONS.RESTAURANT_KDS_UPDATE],
    group: 'OPERATIONS',
  },
];

const SALON_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'salon-appointments',
    label: 'Appointments, Resources & Queue',
    path: '/salon/appointments',
    icon: 'Scissors',
    requiredModule: 'salon.appointments',
    requiredPermissions: [PERMISSIONS.SALON_APPOINTMENT_MANAGE],
    group: 'OPERATIONS',
  },
];

const PHARMACY_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'pharmacy-dispense',
    label: 'Medicine FEFO & Dispensing [Dev]',
    path: '/pharmacy/dispensing',
    icon: 'Pill',
    requiredModule: 'pharmacy.batches',
    requiredPermissions: [PERMISSIONS.PRODUCT_READ],
    group: 'OPERATIONS',
  },
];

const CLINIC_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'clinic-workspace',
    label: 'Clinic Patients, Queue & Rx [Dev]',
    path: '/clinic/workspace',
    icon: 'Stethoscope',
    requiredModule: 'clinic.patients',
    requiredPermissions: [PERMISSIONS.CUSTOMER_READ],
    group: 'OPERATIONS',
  },
];

const RESTAURANT_NAV_ITEMS: ProductNavItem[] = [
  {
    id: 'restaurant-tables',
    label: 'Floor Plan & Tables',
    path: '/restaurant/tables',
    icon: 'UtensilsCrossed',
    requiredModule: 'restaurant.tables',
    requiredPermissions: [PERMISSIONS.RESTAURANT_TABLE_READ],
    group: 'OPERATIONS',
  },
  {
    id: 'restaurant-reservations',
    label: 'Reservations',
    path: '/restaurant/reservations',
    icon: 'CalendarClock',
    requiredModule: 'restaurant.tables',
    requiredPermissions: [PERMISSIONS.RESTAURANT_TABLE_READ],
    group: 'OPERATIONS',
  },
  {
    id: 'restaurant-kds',
    label: 'Kitchen Display (KDS)',
    path: '/restaurant/kds',
    icon: 'ChefHat',
    requiredModule: 'restaurant.kds',
    requiredPermissions: [PERMISSIONS.RESTAURANT_KDS_UPDATE],
    group: 'OPERATIONS',
  },
  {
    id: 'restaurant-recipes',
    label: 'Recipes & Wastage',
    path: '/restaurant/recipes',
    icon: 'ClipboardList',
    requiredModule: 'restaurant.recipes',
    requiredPermissions: [PERMISSIONS.RESTAURANT_RECIPE_MANAGE],
    group: 'CATALOGUE',
  },
  {
    id: 'restaurant-analytics',
    label: 'Restaurant Reports',
    path: '/restaurant/reports',
    icon: 'TrendingUp',
    requiredModule: 'restaurant.tables',
    requiredPermissions: [PERMISSIONS.RESTAURANT_REPORTS_READ],
    group: 'FINANCE',
  },
];

/**
 * Authoritative 15-Product Registry for Nexora Cloud POS Suite.
 * Commercial readiness statuses are strictly enforced — unfinished products
 * are transparently marked PLANNED / IN_DEVELOPMENT rather than falsely published.
 */
export const PRODUCT_REGISTRY: Record<ProductEditionCode, ProductEditionDefinition> = {
  restaurant: {
    code: 'restaurant',
    order: 1,
    name: 'Restaurant POS',
    category: 'Food & Hospitality',
    icon: 'UtensilsCrossed',
    shortDescription:
      'Complete dining room, table management, KOT/BOT routing, real-time Kitchen Display System, bill splitting, and recipe costing.',
    keyFeatures: [
      'Interactive floor plans, table transfers & merges',
      'Dine-in, takeaway & delivery running orders',
      'Idempotent KOT/BOT dispatch & real-time KDS timers',
      'Split/merge bills, service charge & waiter tips',
      'Recipe BOM costing, wastage & single-deduction stock policy',
    ],
    readinessStatus: 'TESTING',
    // Strictly restricted until all STEP 2 Restaurant POS acceptance tests (including Playwright) pass
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [
      ...CORE_MODULES,
      'restaurant.tables',
      'restaurant.kot',
      'restaurant.kds',
      'restaurant.recipes',
    ],
    terminology: {
      itemSingular: 'Menu Item',
      itemPlural: 'Menu Items',
      customerSingular: 'Guest',
      saleActionLabel: 'Settle Bill',
    },
    navigation: [...RESTAURANT_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  retail: {
    code: 'retail',
    order: 2,
    name: 'Retail POS',
    category: 'General Retail',
    icon: 'Store',
    shortDescription:
      'High-speed barcode checkout, multi-price lists, supplier GRNs, credit customers, promotions, and shift reconciliation.',
    keyFeatures: [
      'Continuous keyboard-first barcode billing',
      'Supplier purchasing, GRNs & low-stock alerts',
      'Credit customers, loyalty & gift vouchers',
      'Spreadsheet catalogue import & label printing',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [...CORE_MODULES, 'retail.promotions'],
    terminology: {
      itemSingular: 'Product',
      itemPlural: 'Products',
      customerSingular: 'Customer',
      saleActionLabel: 'Complete Sale',
    },
    navigation: [...RETAIL_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  fashion: {
    code: 'fashion',
    order: 3,
    name: 'Clothing & Fashion POS',
    category: 'Apparel & Footwear',
    icon: 'Shirt',
    shortDescription:
      'Size, colour, style, and material variant matrices with variant-level stock, exchanges, collections, and markdowns.',
    keyFeatures: [
      'Parent-product variant matrices with unique barcodes',
      'Size & colour exchanges with price-difference handling',
      'Seasonal collections, markdowns & sell-through analytics',
      'Branch-level variant stock visibility',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [...CORE_MODULES, 'fashion.variants', 'retail.promotions'],
    terminology: {
      itemSingular: 'Style / Variant',
      itemPlural: 'Styles & Variants',
      customerSingular: 'Customer',
      saleActionLabel: 'Complete Sale',
    },
    navigation: [...FASHION_NAV_ITEMS, ...RETAIL_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  supermarket: {
    code: 'supermarket',
    order: 4,
    name: 'Supermarket POS',
    category: 'Grocery & Mini-Marts',
    icon: 'ShoppingBasket',
    shortDescription:
      'Multi-lane high-speed checkout, weighted & price-embedded barcodes, PLU codes, FEFO expiry batches, and shrinkage control.',
    keyFeatures: [
      'Price & weight-embedded scale barcode parsing',
      'FEFO batch selection & near-expiry alerts',
      'Pack-to-unit conversions & automated reorder suggestions',
      'Multi-lane cashier throughput & till drops',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [
      ...CORE_MODULES,
      'supermarket.weighted_barcodes',
      'supermarket.fefo',
      'retail.promotions',
    ],
    terminology: {
      itemSingular: 'SKU / PLU',
      itemPlural: 'Catalogue Items',
      customerSingular: 'Shopper',
      saleActionLabel: 'Complete Checkout',
    },
    navigation: [...SUPERMARKET_NAV_ITEMS, ...RETAIL_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  hardware: {
    code: 'hardware',
    order: 5,
    name: 'Hardware POS',
    category: 'Construction & Electrical',
    icon: 'Wrench',
    shortDescription:
      'Fractional base-unit conversions, contractor & project accounts, quotations-to-invoice, and partial yard deliveries.',
    keyFeatures: [
      'Box, bag, metre, foot, kg & litre base-unit conversions',
      'Contractor & project credit accounts with cheque tracking',
      'Quotation → Sales Order → Partial Delivery → Invoice',
      'Warehouse & yard stock reservations',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [...CORE_MODULES, 'hardware.quotations'],
    terminology: {
      itemSingular: 'Material / Part',
      itemPlural: 'Materials',
      customerSingular: 'Contractor / Customer',
      saleActionLabel: 'Issue Invoice',
    },
    navigation: [...TRADE_B2B_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  mobile: {
    code: 'mobile',
    order: 6,
    name: 'Mobile & Electronics POS',
    category: 'Phones & Computing',
    icon: 'Smartphone',
    shortDescription:
      'Strict IMEI & serial-number device tracking, warranty claims, trade-ins, and technician repair job cards.',
    keyFeatures: [
      'Dual-IMEI & serial validation preventing duplicate device sales',
      'Customer & supplier warranty certificates and claims',
      'Repair job cards, technician assignment & parts consumption',
      'Accessory bundles & trade-in condition records',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [...CORE_MODULES, 'mobile.imei', 'mobile.repairs'],
    terminology: {
      itemSingular: 'Device / Accessory',
      itemPlural: 'Devices & Accessories',
      customerSingular: 'Customer',
      saleActionLabel: 'Complete Sale',
    },
    navigation: [...MOBILE_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  wholesale: {
    code: 'wholesale',
    order: 7,
    name: 'Wholesale POS',
    category: 'Distribution & B2B',
    icon: 'Boxes',
    shortDescription:
      'Quantity price tiers, MOQ, picking & packing lists, partial dispatches without double stock deduction, and ageing.',
    keyFeatures: [
      'Customer-specific pricing tiers & minimum order quantities',
      'Picking lists, packing lists, delivery notes & backorders',
      'Partial settlements, cheques & receivable ageing',
      'Sales rep assignments & commission reporting',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [...CORE_MODULES, 'wholesale.orders', 'hardware.quotations'],
    terminology: {
      itemSingular: 'Line Item',
      itemPlural: 'Wholesale Catalogue',
      customerSingular: 'Trade Account',
      saleActionLabel: 'Issue Tax Invoice',
    },
    navigation: [...TRADE_B2B_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  bakery: {
    code: 'bakery',
    order: 8,
    name: 'Bakery POS',
    category: 'Bakery & Pastry',
    icon: 'Croissant',
    shortDescription:
      'Recipe BOM production batches converting raw ingredients to finished daily stock, custom cake orders, and shelf-life wastage.',
    keyFeatures: [
      'Production batches consuming raw materials once (no double deduction)',
      'Custom cake orders with decoration notes & advance deposits',
      'Shelf-life tracking, near-expiry markdowns & wastage logs',
      'Fast counter checkout & outlet stock transfers',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [...CORE_MODULES, 'bakery.production', 'bakery.custom_orders', 'retail.promotions'],
    terminology: {
      itemSingular: 'Bakery Item',
      itemPlural: 'Bakery Items',
      customerSingular: 'Customer',
      saleActionLabel: 'Complete Order',
    },
    navigation: [...BAKERY_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  cafe: {
    code: 'cafe',
    order: 9,
    name: 'Café & Fast Food POS',
    category: 'Quick-Service Food',
    icon: 'Coffee',
    shortDescription:
      'Streamlined counter ordering without mandatory tables, drink size/ice/sugar customisation, KDS stations, and collection queue.',
    keyFeatures: [
      'Touch-friendly counter menu grid & combo upgrades',
      'Drink sizes, ice/sugar modifiers & add-ons',
      'Kitchen/barista prep display & customer collection queue',
      'Happy-hour promos, packaging stock & peak-hour analytics',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [
      ...CORE_MODULES,
      'restaurant.kot',
      'restaurant.kds',
      'cafe.counter_queue',
      'retail.promotions',
    ],
    terminology: {
      itemSingular: 'Item',
      itemPlural: 'Menu',
      customerSingular: 'Guest',
      saleActionLabel: 'Pay & Queue Order',
    },
    navigation: [...CAFE_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  salon: {
    code: 'salon',
    order: 10,
    name: 'Salon & Spa POS',
    category: 'Beauty & Wellness',
    icon: 'Scissors',
    shortDescription:
      'Staff & chair/room appointment calendars with double-booking prevention, packages, service commissions, and retail add-ons.',
    keyFeatures: [
      'Appointment calendar, walk-in queue & chair/room scheduling',
      'Service duration, staff pricing & deposit tracking',
      'Packages, memberships & staff commissions with refund reversal',
      'Optional consumable deduction separate from retail stock',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [...CORE_MODULES, 'salon.appointments', 'salon.commissions', 'retail.promotions'],
    terminology: {
      itemSingular: 'Service / Product',
      itemPlural: 'Services & Products',
      customerSingular: 'Client',
      saleActionLabel: 'Checkout',
    },
    navigation: [...SALON_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  pharmacy: {
    code: 'pharmacy',
    order: 11,
    name: 'Pharmacy POS',
    category: 'Healthcare Retail',
    icon: 'Pill',
    shortDescription:
      'Batch-level medicine inventory, strict FEFO dispensing, hard-blocking of expired/recalled stock, and pharmacist verification.',
    keyFeatures: [
      'Generic/brand, strength, dosage form & strip/box/tablet conversions',
      'Strict FEFO selection blocking expired, recalled & quarantined batches',
      'Prescription verification & authorised dispensing approval',
      'Full batch traceability & regulatory-reviewed workflows',
    ],
    readinessStatus: 'IN_DEVELOPMENT',
    demoPublished: false,
    requiresHealthcareBoundary: true,
    defaultModules: [...CORE_MODULES, 'pharmacy.batches', 'pharmacy.prescriptions', 'supermarket.fefo'],
    terminology: {
      itemSingular: 'Medicine',
      itemPlural: 'Medicines',
      customerSingular: 'Patient / Customer',
      saleActionLabel: 'Dispense & Bill',
    },
    navigation: [...PHARMACY_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  'auto-parts': {
    code: 'auto-parts',
    order: 12,
    name: 'Auto Parts POS',
    category: 'Automotive Spare Parts',
    icon: 'Car',
    shortDescription:
      'OEM & interchange part numbers, verified vehicle fitment search, shelf bins, refundable core deposits, and workshop credit.',
    keyFeatures: [
      'Fast OEM, aftermarket & alternative part-number search',
      'Verified make/model/year/engine compatibility lookup',
      'Shelf bin locations, reservations & backorders',
      'Battery/core exchange deposits & workshop statements',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [...CORE_MODULES, 'auto_parts.fitment', 'hardware.quotations'],
    terminology: {
      itemSingular: 'Spare Part',
      itemPlural: 'Spare Parts',
      customerSingular: 'Workshop / Customer',
      saleActionLabel: 'Issue Invoice',
    },
    navigation: [...AUTO_PARTS_NAV_ITEMS, ...TRADE_B2B_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  bookshop: {
    code: 'bookshop',
    order: 13,
    name: 'Bookshop POS',
    category: 'Books & Stationery',
    icon: 'BookOpen',
    shortDescription:
      'ISBN-10/13 scanning & metadata, school booklist bundles, institutional orders, and publisher consignment stock settlement.',
    keyFeatures: [
      'ISBN-10 & ISBN-13 validation, author, publisher & edition search',
      'School grade booklist bundles & educational institution credit',
      'Segregated publisher consignment stock & settlement reports',
      'Customer book reservations & special orders',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [...CORE_MODULES, 'bookshop.isbn', 'bookshop.consignment', 'retail.promotions'],
    terminology: {
      itemSingular: 'Title / Item',
      itemPlural: 'Books & Stationery',
      customerSingular: 'Customer / School',
      saleActionLabel: 'Complete Sale',
    },
    navigation: [...BOOKSHOP_NAV_ITEMS, ...RETAIL_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  cosmetics: {
    code: 'cosmetics',
    order: 14,
    name: 'Cosmetics POS',
    category: 'Beauty & Fragrance',
    icon: 'Sparkles',
    shortDescription:
      'Shade & fragrance variants, batch expiry/PAO tracking, segregated non-sellable tester inventory, and consultant commissions.',
    keyFeatures: [
      'Colour shade, fragrance & pack-size variant inventory',
      'Batch expiry & Period-After-Opening (PAO) tracking with FEFO',
      'Dedicated tester & sample stock excluded from sellable inventory',
      'Gift sets, loyalty & beauty consultant commission tracking',
    ],
    readinessStatus: 'TESTING',
    demoPublished: false,
    requiresHealthcareBoundary: false,
    defaultModules: [
      ...CORE_MODULES,
      'fashion.variants',
      'cosmetics.testers',
      'supermarket.fefo',
      'retail.promotions',
    ],
    terminology: {
      itemSingular: 'Product / Shade',
      itemPlural: 'Cosmetics Catalogue',
      customerSingular: 'Customer',
      saleActionLabel: 'Complete Sale',
    },
    navigation: [...COSMETICS_NAV_ITEMS, ...FASHION_NAV_ITEMS, ...RETAIL_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
  clinic: {
    code: 'clinic',
    order: 15,
    name: 'Clinic & Dispensary Management System',
    category: 'Private Healthcare',
    icon: 'Stethoscope',
    shortDescription:
      'Dedicated privacy-hardened clinic platform for patient registration, privacy-safe queues, doctor encounters, prescriptions, and dispensary.',
    keyFeatures: [
      'Isolated healthcare production environment & PHI access logging',
      'Doctor-only clinical workspace with signed amendments',
      'Doctor-authored prescriptions with partial batch dispensing',
      'Role-segregated reception, consultation, dispensary & billing',
    ],
    readinessStatus: 'IN_DEVELOPMENT',
    demoPublished: false,
    requiresHealthcareBoundary: true,
    defaultModules: [
      ...CORE_MODULES,
      'clinic.patients',
      'clinic.encounters',
      'clinic.dispensary',
      'pharmacy.batches',
      'pharmacy.prescriptions',
    ],
    terminology: {
      itemSingular: 'Medicine / Service',
      itemPlural: 'Dispensary & Services',
      customerSingular: 'Patient',
      saleActionLabel: 'Settle Clinic Bill',
    },
    navigation: [...CLINIC_NAV_ITEMS, ...PHARMACY_NAV_ITEMS, ...CORE_NAV_ITEMS],
  },
};

export const ALL_PRODUCT_EDITIONS: ProductEditionDefinition[] = Object.values(
  PRODUCT_REGISTRY,
).sort((a, b) => a.order - b.order);

export function getProductEdition(code: ProductEditionCode): ProductEditionDefinition {
  return PRODUCT_REGISTRY[code];
}

export function getVisibleNavigation(
  editionCode: ProductEditionCode,
  enabledModules: ReadonlyArray<FeatureModuleCode>,
  userPermissions: ReadonlyArray<string>,
): ProductNavItem[] {
  const edition = PRODUCT_REGISTRY[editionCode];
  const moduleSet = new Set(enabledModules);
  const permSet = new Set(userPermissions);
  return edition.navigation.filter(
    (item) =>
      moduleSet.has(item.requiredModule) &&
      item.requiredPermissions.every((perm) => permSet.has(perm)),
  );
}

// ============================================================================
// HIRUNA M1 — TYPED MODULE COMPATIBILITY REGISTRY & EFFECTIVE CONFIG CASCADE
// ============================================================================

export interface ModuleMetadata {
  code: FeatureModuleCode;
  label: string;
  category: 'CORE' | 'HOSPITALITY' | 'RETAIL_TRADE' | 'SERVICE' | 'HEALTHCARE';
  dependsOn: FeatureModuleCode[];
  incompatibleWith: FeatureModuleCode[];
  requiresHealthcareBoundary: boolean;
  schemaVersion: number;
}

const HOSPITALITY_AND_SERVICE_MODULES: FeatureModuleCode[] = [
  'restaurant.tables',
  'restaurant.kot',
  'restaurant.kds',
  'restaurant.recipes',
  'bakery.production',
  'bakery.custom_orders',
  'cafe.counter_queue',
  'salon.appointments',
  'salon.commissions',
];

const HEALTHCARE_MODULES: FeatureModuleCode[] = [
  'pharmacy.batches',
  'pharmacy.prescriptions',
  'clinic.patients',
  'clinic.encounters',
  'clinic.dispensary',
];

export const MODULE_REGISTRY: Record<FeatureModuleCode, ModuleMetadata> = {
  'core.pos': { code: 'core.pos', label: 'POS Billing Core', category: 'CORE', dependsOn: [], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'core.catalogue': { code: 'core.catalogue', label: 'Product & Service Catalogue', category: 'CORE', dependsOn: [], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'core.inventory': { code: 'core.inventory', label: 'Inventory Ledger', category: 'CORE', dependsOn: ['core.catalogue'], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'core.purchasing': { code: 'core.purchasing', label: 'Purchasing & GRN', category: 'CORE', dependsOn: ['core.inventory'], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'core.customers': { code: 'core.customers', label: 'Customers & Credit', category: 'CORE', dependsOn: [], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'core.shifts': { code: 'core.shifts', label: 'Cash Register Shifts', category: 'CORE', dependsOn: ['core.pos'], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'core.returns': { code: 'core.returns', label: 'Returns & Credit Notes', category: 'CORE', dependsOn: ['core.pos'], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'core.expenses': { code: 'core.expenses', label: 'Operational Expenses', category: 'CORE', dependsOn: [], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'core.reports': { code: 'core.reports', label: 'Reports & Exports', category: 'CORE', dependsOn: [], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'core.printing': { code: 'core.printing', label: 'Thermal & A4 Printing', category: 'CORE', dependsOn: [], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },

  'restaurant.tables': { code: 'restaurant.tables', label: 'Restaurant Floor Plan & Tables', category: 'HOSPITALITY', dependsOn: ['core.pos'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'restaurant.kot': { code: 'restaurant.kot', label: 'Kitchen/Bar Order Tickets (KOT/BOT)', category: 'HOSPITALITY', dependsOn: ['core.pos'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'restaurant.kds': { code: 'restaurant.kds', label: 'Kitchen Display System (KDS)', category: 'HOSPITALITY', dependsOn: ['restaurant.kot'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'restaurant.recipes': { code: 'restaurant.recipes', label: 'Recipes, BOM & Wastage', category: 'HOSPITALITY', dependsOn: ['core.inventory'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },

  'bakery.production': { code: 'bakery.production', label: 'Bakery BOM Production Batches', category: 'HOSPITALITY', dependsOn: ['core.inventory'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'bakery.custom_orders': { code: 'bakery.custom_orders', label: 'Custom Cake Orders & Calendar', category: 'HOSPITALITY', dependsOn: ['bakery.production', 'core.customers'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'cafe.counter_queue': { code: 'cafe.counter_queue', label: 'Café Counter Queue & Collection', category: 'HOSPITALITY', dependsOn: ['core.pos'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },

  'salon.appointments': { code: 'salon.appointments', label: 'Salon Appointments & Resources', category: 'SERVICE', dependsOn: ['core.customers'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'salon.commissions': { code: 'salon.commissions', label: 'Salon Staff Commissions & Tips', category: 'SERVICE', dependsOn: ['salon.appointments'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },

  'retail.promotions': { code: 'retail.promotions', label: 'Promotions, Vouchers & Loyalty', category: 'RETAIL_TRADE', dependsOn: ['core.pos'], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'fashion.variants': { code: 'fashion.variants', label: 'Fashion Variant Matrix & Layaway', category: 'RETAIL_TRADE', dependsOn: ['core.inventory'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'supermarket.weighted_barcodes': { code: 'supermarket.weighted_barcodes', label: 'Weighted/Price EAN-13 Scale Barcodes', category: 'RETAIL_TRADE', dependsOn: ['core.pos'], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'supermarket.fefo': { code: 'supermarket.fefo', label: 'Strict FEFO Expiry Batch Engine', category: 'RETAIL_TRADE', dependsOn: ['core.inventory'], incompatibleWith: [], requiresHealthcareBoundary: false, schemaVersion: 1 },
  'hardware.quotations': { code: 'hardware.quotations', label: 'B2B Quotations, Orders & Deliveries', category: 'RETAIL_TRADE', dependsOn: ['core.inventory', 'core.customers'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'wholesale.orders': { code: 'wholesale.orders', label: 'Wholesale Tiers & Pick/Pack', category: 'RETAIL_TRADE', dependsOn: ['hardware.quotations'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'mobile.imei': { code: 'mobile.imei', label: 'Dual-IMEI / Serialised Device Control', category: 'RETAIL_TRADE', dependsOn: ['core.inventory'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'mobile.repairs': { code: 'mobile.repairs', label: 'Repair Job Cards & Parts', category: 'RETAIL_TRADE', dependsOn: ['mobile.imei'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'auto_parts.fitment': { code: 'auto_parts.fitment', label: 'OEM & Verified Vehicle Fitment', category: 'RETAIL_TRADE', dependsOn: ['core.catalogue'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'bookshop.isbn': { code: 'bookshop.isbn', label: 'ISBN-10/13 & School Booklists', category: 'RETAIL_TRADE', dependsOn: ['core.catalogue'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'bookshop.consignment': { code: 'bookshop.consignment', label: 'Segregated Publisher Consignment', category: 'RETAIL_TRADE', dependsOn: ['bookshop.isbn'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },
  'cosmetics.testers': { code: 'cosmetics.testers', label: 'Segregated Non-Sellable Tester Stock', category: 'RETAIL_TRADE', dependsOn: ['core.inventory'], incompatibleWith: HEALTHCARE_MODULES, requiresHealthcareBoundary: false, schemaVersion: 1 },

  'pharmacy.batches': { code: 'pharmacy.batches', label: 'Medicine FEFO & Recall Trace [Healthcare]', category: 'HEALTHCARE', dependsOn: ['core.inventory'], incompatibleWith: HOSPITALITY_AND_SERVICE_MODULES, requiresHealthcareBoundary: true, schemaVersion: 1 },
  'pharmacy.prescriptions': { code: 'pharmacy.prescriptions', label: 'Prescription Verification & Dispensing [Healthcare]', category: 'HEALTHCARE', dependsOn: ['pharmacy.batches'], incompatibleWith: HOSPITALITY_AND_SERVICE_MODULES, requiresHealthcareBoundary: true, schemaVersion: 1 },
  'clinic.patients': { code: 'clinic.patients', label: 'Isolated Patient Registry & Queue [Healthcare]', category: 'HEALTHCARE', dependsOn: ['core.pos'], incompatibleWith: HOSPITALITY_AND_SERVICE_MODULES, requiresHealthcareBoundary: true, schemaVersion: 1 },
  'clinic.encounters': { code: 'clinic.encounters', label: 'Doctor Signed Clinical Encounters [Healthcare]', category: 'HEALTHCARE', dependsOn: ['clinic.patients'], incompatibleWith: HOSPITALITY_AND_SERVICE_MODULES, requiresHealthcareBoundary: true, schemaVersion: 1 },
  'clinic.dispensary': { code: 'clinic.dispensary', label: 'Clinic Partial Dispensary [Healthcare]', category: 'HEALTHCARE', dependsOn: ['clinic.patients', 'pharmacy.batches', 'pharmacy.prescriptions'], incompatibleWith: HOSPITALITY_AND_SERVICE_MODULES, requiresHealthcareBoundary: true, schemaVersion: 1 },
};

export interface ModuleValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  requiresHealthcareBoundary: boolean;
}

/**
 * Validates requested module sets with deny-by-default rules:
 * - Rejects unknown module codes
 * - Rejects missing dependencies
 * - Rejects incompatible hybrid combinations (e.g., Restaurant + Clinic)
 * - Blocks healthcare module activation on non-HEALTHCARE production environments
 */
export function validateModuleCombination(params: {
  editionCode: ProductEditionCode;
  environment: 'PRODUCTION' | 'DEMO' | 'HEALTHCARE';
  modules: ReadonlyArray<string>;
  allowHealthcareProductionActivation?: boolean;
}): ModuleValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const unique = Array.from(new Set(params.modules));
  const moduleSet = new Set<string>(unique);
  let requiresHealthcareBoundary = PRODUCT_REGISTRY[params.editionCode].requiresHealthcareBoundary;

  for (const mod of unique) {
    if (!(mod in MODULE_REGISTRY)) {
      errors.push(`Unknown module code rejected (deny-by-default): ${mod}`);
      continue;
    }
    const meta = MODULE_REGISTRY[mod as FeatureModuleCode];
    if (meta.requiresHealthcareBoundary) {
      requiresHealthcareBoundary = true;
    }
    for (const dep of meta.dependsOn) {
      if (!moduleSet.has(dep)) {
        errors.push(`Module "${mod}" requires dependency "${dep}" to be enabled.`);
      }
    }
    for (const inc of meta.incompatibleWith) {
      if (moduleSet.has(inc)) {
        errors.push(`Incompatible hybrid rejected: "${mod}" cannot be combined with "${inc}".`);
      }
    }
  }

  if (requiresHealthcareBoundary && params.environment === 'PRODUCTION') {
    errors.push(
      'Healthcare modules/editions cannot be enabled in a commercial PRODUCTION environment. Dedicated HEALTHCARE boundary and clinical/regulatory sign-off are required.',
    );
  }
  if (
    requiresHealthcareBoundary &&
    params.environment === 'HEALTHCARE' &&
    !params.allowHealthcareProductionActivation
  ) {
    errors.push(
      'Healthcare production activation remains BLOCKED pending SLMC, NMRA, and PDPA sign-off.',
    );
  }
  if (requiresHealthcareBoundary && params.environment === 'DEMO') {
    warnings.push('Healthcare sandbox active: strictly fictional dev/demo patient records only.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    requiresHealthcareBoundary,
  };
}

export interface EffectiveConfigInput {
  editionCode: ProductEditionCode;
  environment: 'PRODUCTION' | 'DEMO' | 'HEALTHCARE';
  revision: number;
  planLimits: { branchLimit: number; terminalLimit: number; userLimit: number };
  tenantEnabledModules: ReadonlyArray<FeatureModuleCode>;
  tenantSettings?: {
    businessName?: string;
    defaultLocale?: string;
    receiptPaperWidth?: string;
    defaultServiceChargeBps?: number;
    allowNegativeStock?: boolean;
    loyaltyEarnPerMinor?: number;
    offlineCashEnabled?: boolean;
  };
  branchOverride?: {
    branchId: string;
    serviceChargeBps?: number | null;
    receiptHeader?: string | null;
    receiptFooter?: string | null;
  };
  terminalOverride?: {
    terminalId: string;
    paperWidth?: string;
  };
  customFields?: Array<{
    entityType: string;
    fieldKey: string;
    label: string;
    fieldType: string;
    isRequired: boolean;
    isVisible: boolean;
  }>;
  userPermissions?: ReadonlyArray<string>;
}

/**
 * Deterministic hierarchical configuration resolver:
 * Platform defaults -> Edition defaults -> Plan limits -> Tenant revision -> Branch override -> Terminal override.
 */
export function resolveEffectiveConfig(input: EffectiveConfigInput) {
  const edition = PRODUCT_REGISTRY[input.editionCode];
  // Deny-by-default: only allow valid registered modules that pass tenant enablement
  const allowedModules = input.tenantEnabledModules.filter((m) => m in MODULE_REGISTRY);
  const isHealthcare =
    edition.requiresHealthcareBoundary ||
    allowedModules.some((m) => MODULE_REGISTRY[m].requiresHealthcareBoundary);

  const effectiveServiceChargeBps =
    input.branchOverride?.serviceChargeBps !== undefined &&
    input.branchOverride.serviceChargeBps !== null
      ? input.branchOverride.serviceChargeBps
      : (input.tenantSettings?.defaultServiceChargeBps ?? 0);

  const effectivePaperWidth =
    input.terminalOverride?.paperWidth ?? input.tenantSettings?.receiptPaperWidth ?? '80mm';

  // Strictly block offline cash queueing for Healthcare editions
  const offlineCashAllowed = !isHealthcare && (input.tenantSettings?.offlineCashEnabled ?? true);

  const visibleNavigation = input.userPermissions
    ? getVisibleNavigation(input.editionCode, allowedModules, input.userPermissions)
    : [];

  return {
    schemaVersion: 1,
    revision: input.revision,
    editionCode: input.editionCode,
    editionName: edition.name,
    environment: input.environment,
    requiresHealthcareBoundary: isHealthcare,
    enabledModules: allowedModules,
    limits: input.planLimits,
    effectiveSettings: {
      businessName: input.tenantSettings?.businessName ?? edition.name,
      currencyCode: 'LKR',
      timezone: 'Asia/Colombo',
      locale: input.tenantSettings?.defaultLocale ?? 'en-LK',
      serviceChargeBps: effectiveServiceChargeBps,
      receiptPaperWidth: effectivePaperWidth,
      receiptHeader: input.branchOverride?.receiptHeader ?? null,
      receiptFooter: input.branchOverride?.receiptFooter ?? null,
      allowNegativeStock: isHealthcare ? false : (input.tenantSettings?.allowNegativeStock ?? false),
      loyaltyEarnPerMinor: input.tenantSettings?.loyaltyEarnPerMinor ?? 10000,
      offlineCashAllowed,
    },
    customFields: (input.customFields ?? []).filter((f) => f.isVisible),
    visibleNavPaths: visibleNavigation.map((n) => n.path),
  };
}

/**
 * Mandatory baseline POS modules required for day-to-day billing, catalogue, returns,
 * cash register reconciliation, and thermal/A4 bill printing in every commercial shop.
 */
export const ESSENTIAL_POS_MODULES: ReadonlyArray<FeatureModuleCode> = [
  'core.pos',
  'core.catalogue',
  'core.returns',
  'core.printing',
  'core.shifts',
];

/**
 * Optional business modules that a Nexora administrator can enable or disable per customer
 * (e.g., adding Inventory, Reports/Finance, Purchasing, Customers, Expenses, or Promotions).
 */
export const OPTIONAL_BUSINESS_MODULES: ReadonlyArray<FeatureModuleCode> = [
  'core.inventory',
  'core.reports',
  'core.customers',
  'core.purchasing',
  'core.expenses',
  'retail.promotions',
];

/**
 * Returns ONLY the compulsory base POS modules (POS Terminal, Products & Barcodes,
 * Sales & Returns, Thermal/A4 Bill Printing, Cash Register Shifts) plus that edition's
 * core operational industry modules — explicitly excluding optional business add-ons
 * (Inventory, Purchasing, Customers, Expenses, Reports, Promotions, and Recipe Costing).
 */
export function getEditionBaseModules(editionCode: ProductEditionCode): FeatureModuleCode[] {
  const edition = PRODUCT_REGISTRY[editionCode];
  const optionalSet = new Set<FeatureModuleCode>([
    ...OPTIONAL_BUSINESS_MODULES,
    'restaurant.recipes',
  ]);
  const baseIndustryModules = edition.defaultModules.filter((m) => !optionalSet.has(m));
  return Array.from(new Set<FeatureModuleCode>([...ESSENTIAL_POS_MODULES, ...baseIndustryModules]));
}

export interface BlueprintModuleOption {
  code: FeatureModuleCode;
  label: string;
  group: 'ESSENTIAL' | 'INDUSTRY' | 'OPTIONAL';
  dependsOn: FeatureModuleCode[];
  pages: Array<{ label: string; path: string; navGroup: ProductNavItem['group'] }>;
  defaultEnabled: boolean;
}

export interface EditionModuleBlueprint {
  editionCode: ProductEditionCode;
  editionName: string;
  category: string;
  requiresHealthcareBoundary: boolean;
  essentialModules: BlueprintModuleOption[];
  industryModules: BlueprintModuleOption[];
  optionalModules: BlueprintModuleOption[];
}

/**
 * Builds the structured function/page blueprint for any of the 15 POS products so Super Admin
 * can configure essential billing/printer functions, industry pages, and optional business add-ons
 * (inventory, reports, purchasing, customers, expenses, promotions) per customer.
 */
export function getEditionModuleBlueprint(
  editionCode: ProductEditionCode,
  savedDefaultModules?: ReadonlyArray<string>,
): EditionModuleBlueprint {
  const edition = PRODUCT_REGISTRY[editionCode];
  const essentialSet = new Set<FeatureModuleCode>(ESSENTIAL_POS_MODULES);
  const optionalSet = new Set<FeatureModuleCode>(OPTIONAL_BUSINESS_MODULES);
  const activeDefaults = new Set<string>(
    savedDefaultModules && savedDefaultModules.length > 0
      ? savedDefaultModules
      : edition.defaultModules,
  );

  const pagesForModule = (code: FeatureModuleCode) =>
    edition.navigation
      .filter((nav) => nav.requiredModule === code)
      .map((nav) => ({ label: nav.label, path: nav.path, navGroup: nav.group }));

  const toOption = (
    code: FeatureModuleCode,
    group: BlueprintModuleOption['group'],
  ): BlueprintModuleOption => {
    const meta = MODULE_REGISTRY[code];
    return {
      code,
      label: meta.label,
      group,
      dependsOn: meta.dependsOn,
      pages: pagesForModule(code),
      defaultEnabled: group === 'ESSENTIAL' || activeDefaults.has(code),
    };
  };

  const industryCodes = edition.defaultModules.filter(
    (m) => !essentialSet.has(m) && !optionalSet.has(m),
  );
  const used = new Set<FeatureModuleCode>([...ESSENTIAL_POS_MODULES, ...industryCodes]);
  const optionalCodes = OPTIONAL_BUSINESS_MODULES.filter((m) => !used.has(m));

  return {
    editionCode,
    editionName: edition.name,
    category: edition.category,
    requiresHealthcareBoundary: edition.requiresHealthcareBoundary,
    essentialModules: ESSENTIAL_POS_MODULES.map((m) => toOption(m, 'ESSENTIAL')),
    industryModules: industryCodes.map((m) => toOption(m, 'INDUSTRY')),
    optionalModules: optionalCodes.map((m) => toOption(m, 'OPTIONAL')),
  };
}
