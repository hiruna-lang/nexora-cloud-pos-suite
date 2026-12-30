import { expect, test } from '@playwright/test';

const POS_EMAIL = process.env['E2E_POS_EMAIL'] ?? 'hirunawettasinghe2022@gmail.com';
const ADMIN_EMAIL = process.env['SEED_SUPER_ADMIN_EMAIL'] ?? 'hirunawettasinghe2022@gmail.com';

/**
 * End-to-End Browser Acceptance Suite — Product 01: Restaurant POS & Universal Core
 * Runs in a real Chromium browser against live Vite servers, NestJS API, and PostgreSQL.
 */
test.describe('Nexora Cloud POS — Live Browser Acceptance Suite', () => {
  test.skip(
    !process.env['RUN_LIVE_E2E'],
    'Set RUN_LIVE_E2E=1 with running PostgreSQL, API, and Vite servers to execute live E2E acceptance.',
  );

  test('Restaurant POS full browser workflow: Sign In -> Floor Plan -> Reservations -> KDS -> Reports -> Printing -> Settings -> POS -> Language Switch', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('DEMO SANDBOX — WATERMARKED RECEIPTS')).toBeVisible({
      timeout: 15_000,
    });

    // 1. Floor Plan & Tables
    await page.getByRole('link', { name: 'Floor Plan & Tables' }).click();
    await expect(page.getByText('Restaurant Floor Plan & Tables')).toBeVisible();
    await expect(page.getByText('Main Dining Hall')).toBeVisible();

    // 2. Reservations Calendar & REST-05 Takeaway/Delivery Channel Fulfillment
    await page.getByRole('link', { name: 'Reservations' }).click();
    await expect(page.getByText('Table Reservations & Calendar')).toBeVisible();
    await expect(page.getByText(/REST-05 — Takeaway & Delivery Channel Fulfillment/i)).toBeVisible();

    // 3. Kitchen Display System (KDS)
    await page.getByRole('link', { name: 'Kitchen Display (KDS)' }).click();
    await expect(page.getByText('Kitchen Display System (KDS)')).toBeVisible();

    // 4. Restaurant Operational Analytics (Waiter, Table Turnover, Kitchen Prep)
    await page.getByRole('link', { name: 'Restaurant Reports' }).click();
    await expect(page.getByText('Waiter Sales & Performance Report')).toBeVisible();
    await expect(page.getByText('Table Turnover & Dining Duration')).toBeVisible();
    await expect(page.getByText('Kitchen / Bar Preparation Time by Station')).toBeVisible();

    // 5. Printers & Queue
    await page.getByRole('link', { name: 'Printers & Queue' }).click();
    await expect(page.getByText('Thermal & Kitchen Printer Profiles / Print Queue')).toBeVisible();

    // 6. Universal Core: Expenses, Users/MFA/Audit, Settings
    await page.getByRole('link', { name: 'Expenses' }).click();
    await expect(page.getByText('Operational Expenses')).toBeVisible();

    await page.getByRole('link', { name: 'Users, MFA & Audit' }).click();
    await expect(page.getByText('Users, Roles, TOTP MFA & Audit History')).toBeVisible();

    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('button',{name:'Save payment methods'})).toBeVisible();
    await expect(page.getByRole('checkbox',{name:'CASH',exact:true})).toBeChecked();
    await expect(
      page.getByText('Workspace Settings, Entitlements, Business Rules & Custom Fields'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'POS-04 Modules & Config' }).click();
    await expect(
      page.getByText(/POS-04 — Purchased Modules & Resolved Effective Configuration/i),
    ).toBeVisible();
    await page.getByRole('button', { name: 'POS-05 Rules & Approvals' }).click();
    await expect(page.getByText(/POS-05 — Versioned Business Rules/i)).toBeVisible();

    // 6b. Offline Sync Centre (POS-08 — Restricted Emergency Cash-Only IndexedDB Outbox)
    await page.getByRole('link', { name: 'Offline Sync' }).click();
    await expect(
      page.getByText('POS-08 — Restricted Emergency Offline Cash Sync Centre'),
    ).toBeVisible();
    await expect(page.getByText(/CASH ONLY/i)).toBeVisible();

    // 7. POS Terminal loads catalogue from PostgreSQL
    await page.getByRole('link', { name: 'POS Terminal' }).click();
    await expect(page.getByText('Chicken Kottu Roti / චිකන් කොත්තු')).toBeVisible();

    // 8. Verify Sinhala & Tamil i18n language switching works cleanly
    await page.getByLabel('Display language').selectOption('si-LK');
    await expect(page.getByRole('link', { name: 'මේස සැලැස්ම' })).toBeVisible();
    await page.getByLabel('Display language').selectOption('ta-LK');
    await expect(page.getByRole('link', { name: 'மேசை திட்டம்' })).toBeVisible();
    await page.getByLabel('Display language').selectOption('en-LK');
  });

  test('Super Admin Control Centre authenticates against Control-Plane DB and renders all SaaS operations modules', async ({
    page,
  }) => {
    const adminUrl = process.env['E2E_ADMIN_URL'] ?? 'http://localhost:5174';
    await page.goto(adminUrl);
    await page.getByLabel('Nexora Staff Email').fill(ADMIN_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_SUPER_ADMIN_PASSWORD'] ?? 'NexoraAdmin#2026');
    await page.getByRole('button', { name: 'Sign In to Control Plane' }).click();

    await expect(page.getByText('Control-Plane Overview (Live Database)')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'POS Products (15)' }).click();
    await expect(page.getByText('POS Product Editions Registry (Live Database)')).toBeVisible();
    await expect(
      page.getByText('SA-04 — Module Compatibility & Hybrid Dependency Validator'),
    ).toBeVisible();

    // Verify clicking Restaurant POS opens the actual Base Restaurant POS directly (no login screen, no Demo banner, no optional Inventory/Purchasing/Expenses)
    const [basePosPage] = await Promise.all([
      page.context().waitForEvent('page'),
      page.locator('[data-edition="restaurant"]').getByRole('button', { name: /Restaurant POS/i }).click(),
    ]);
    await basePosPage.waitForLoadState('domcontentloaded');
    await expect(basePosPage.getByRole('link', { name: 'POS Terminal' })).toBeVisible({ timeout: 15_000 });
    await expect(basePosPage.getByRole('link', { name: 'Floor Plan & Tables' })).toBeVisible();
    await expect(basePosPage.getByRole('link', { name: 'Products' })).toBeVisible();
    await expect(basePosPage.getByRole('link', { name: 'Printers & Queue' })).toBeVisible();
    await expect(basePosPage.getByRole('link', { name: 'Inventory Ledger' })).toHaveCount(0);
    await expect(basePosPage.getByRole('link', { name: 'Purchasing & GRN' })).toHaveCount(0);
    await expect(basePosPage.getByText('DEMO SANDBOX — WATERMARKED RECEIPTS')).toHaveCount(0);
    await basePosPage.close();

    // Verify Build POS & Login opens the Clothing & Fashion Function Builder workbench
    await page
      .locator('[data-edition="fashion"]')
      .getByRole('button', { name: 'Build POS & Login' })
      .click();
    await expect(
      page.getByText('Clothing & Fashion POS — POS Function Builder & Customer Login Provisioning'),
    ).toBeVisible();
    await expect(page.getByText('1. Essential POS Functions (Always Included)')).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Thermal & A4 Printing')).toBeVisible();
    await expect(page.getByText('Live Customer Pages Preview')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Paid Client POS' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Temporary Demo / Trial' })).toBeVisible();
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    await page.getByRole('button', { name: 'Leads & Private Trials' }).click();
    await expect(page.getByText('Leads, Private Trials & Demo Logins')).toBeVisible();

    await page.getByRole('button', { name: 'Subscriptions & Contracts' }).click();
    await expect(page.getByText('Subscriptions, Annual Renewals & Contracts')).toBeVisible();

    await page.getByRole('button', { name: 'Nexora Invoices & Pay' }).click();
    await expect(page.getByText('Nexora Invoices & Payment Collections')).toBeVisible();

    await page.getByRole('button', { name: 'Servers, Backups & Releases' }).click();
    await expect(
      page.getByText('Servers, Encrypted Backups, Releases & Deployments'),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Support & Access Grants' }).click();
    await expect(
      page.getByText('Support Tickets & Audited Support Access Grants'),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Admins, MFA & Audit' }).click();
    await expect(
      page.getByText('Nexora Staff Administrators, TOTP MFA & Activity Logs'),
    ).toBeVisible();
    await expect(page.getByText('SA-07 — Active Staff Sessions & Revocation')).toBeVisible();
    await expect(
      page.getByText('SA-08 — Tenant Export, Retention & Offboarding Governance'),
    ).toBeVisible();
  });

  test('Retail POS browser acceptance: isolated retail sandbox -> Promotions & Gift Vouchers -> Bulk CSV/XLSX Import & Barcode Labels -> POS Terminal', async ({
    page,
  }) => {
    await page.goto('/?edition=retail&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Lanka Mart General Store (Demo)')).toBeVisible({ timeout: 15_000 });

    await page.getByRole('link', { name: 'Promotions, Vouchers & Loyalty' }).click();
    await expect(page.getByText('Promotions, Coupons, Gift Vouchers & Loyalty')).toBeVisible();

    await page.getByRole('link', { name: 'Bulk Import & Labels' }).click();
    await expect(
      page.getByText('Bulk CSV / Spreadsheet Product Import & Barcode Labels'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Validate & Preview Duplicates' }).click();
    await expect(page.getByText('TEA-200G')).toBeVisible({ timeout: 10_000 });

    await page.getByRole('link', { name: 'POS Terminal' }).click();
    await expect(page.getByPlaceholder('Scan barcode [F2] & press Enter')).toBeVisible();
  });

  test('Clothing & Fashion POS browser acceptance: isolated fashion sandbox -> Style Matrix & Collections -> Exchanges, Layaway & Commissions', async ({
    page,
  }) => {
    await page.goto('/?edition=fashion&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Ceylon Loom Apparel (Demo)')).toBeVisible({ timeout: 15_000 });

    await page.getByRole('link', { name: 'Style Matrix & Collections' }).click();
    await expect(
      page.getByText('Clothing & Fashion — Variant Matrix, Collections & Sell-Through'),
    ).toBeVisible();
    await expect(page.getByText('Collection Sell-Through & Stock Ageing')).toBeVisible();

    await page.getByRole('link', { name: 'Exchanges, Layaway & Comm.' }).click();
    await expect(
      page.getByText('Size & Colour Exchanges, Layaway Reservations & Staff Commissions'),
    ).toBeVisible();
  });

  test('Supermarket POS browser acceptance: isolated supermarket sandbox -> Checkout Lane (PLU/Scale) -> FEFO Batches, Reorder & Analytics', async ({
    page,
  }) => {
    await page.goto('/?edition=supermarket&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('FreshWay Supermarket (Demo)')).toBeVisible({ timeout: 15_000 });

    await page.getByRole('link', { name: 'Supermarket Lane & PLU' }).click();
    await expect(
      page.getByText('Supermarket High-Speed Checkout Lane (PLU & Scale Barcodes)'),
    ).toBeVisible();

    await page.getByRole('link', { name: 'FEFO Batches, Shrinkage & Ops' }).click();
    await expect(
      page.getByText('Supermarket Operations — FEFO Batches, Expiry Alerts, Reorder & Analytics'),
    ).toBeVisible();
    await expect(page.getByText('Department Profitability')).toBeVisible();
  });

  test('Hardware POS & Wholesale POS browser acceptance: Quotations/Orders/Backorders -> Projects, Cheques, Advances & B2B Profitability', async ({
    page,
  }) => {
    await page.goto('/?edition=hardware&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Metro Builders Hardware (Demo)')).toBeVisible({ timeout: 15_000 });

    await page.getByRole('link', { name: 'Quotations, Orders & Dispatch' }).click();
    await expect(
      page.getByText('Quotations, Sales Orders, Partial Deliveries & Backorders'),
    ).toBeVisible();

    await page.getByRole('link', { name: 'Projects, Tiers, Cheques & Adv.' }).click();
    await expect(
      page.getByText('Contractor Projects, Customer Advances, Cheques & B2B Profitability'),
    ).toBeVisible();

    // Verify Wholesale POS edition also loads cleanly with dedicated branding and B2B modules
    await page.goto('/?edition=wholesale&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Serendib Wholesale Distributors (Demo)')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('link', { name: 'Quotations, Orders & Dispatch' }).click();
    await expect(page.getByText('Pending Backorders (Undelivered Quantities)')).toBeVisible();
  });

  test('Product 06 Mobile & Electronics POS: IMEI Devices, Trade-Ins & Repair Job Cards', async ({
    page,
  }) => {
    await page.goto('/?edition=mobile&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Colombo Mobile Hub & Repairs (Demo)')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('link', { name: 'IMEI Devices, Trade-ins & Warranty' }).click();
    await expect(page.getByText('IMEI Devices, Trade-Ins & Warranties')).toBeVisible();
    await page.getByLabel('Warranty search').fill('no-such-warranty-browser-test');
    await expect(page.getByText('No matching warranties.')).toBeVisible();

    await page.getByRole('link', { name: 'Repair Job Cards & Parts' }).click();
    await expect(page.getByText('Repair Job Cards & Profitability')).toBeVisible();
    await expect(page.getByText(/never enter customer device unlock passcodes/i)).toBeVisible();
  });

  test('Product 12 Auto Parts POS: OEM/Fitment Search & Core Exchange Deposits', async ({
    page,
  }) => {
    await page.goto('/?edition=auto-parts&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Lanka Auto Spares & Motors (Demo)')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('link', { name: 'OEM & Vehicle Fitment' }).click();
    await expect(page.getByText('OEM Spare Parts, Verified Fitment & Core Deposits')).toBeVisible();
    const response=page.waitForResponse(r=>r.url().includes('/auto-parts/reports/analytics'));
    await page.getByRole('button',{name:'View report'}).click();
    expect((await response).ok()).toBe(true);
    await expect(page.getByRole('columnheader',{name:'Line margin'})).toBeVisible();
  });

  test('Product 13 Bookshop POS: ISBN Catalogue, Booklists & Segregated Publisher Consignment', async ({
    page,
  }) => {
    await page.goto('/?edition=bookshop&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Sarasavi Educational Bookshop (Demo)')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('link', { name: 'ISBN Catalogue & Booklists' }).click();
    await expect(page.getByText('ISBN Book Catalogue & School Booklists')).toBeVisible();

    await page.getByRole('link', { name: 'Publisher Consignment' }).click();
    await expect(page.getByText('Publisher Consignment & Settlement Ledger')).toBeVisible();
  });

  test('Product 14 Cosmetics POS: Shades, PAO & Segregated Non-Sellable Tester Stock', async ({
    page,
  }) => {
    await page.goto('/?edition=cosmetics&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Ceylon Botanics & Cosmetics (Demo)')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('link', { name: 'Shades, Testers & Beauty Profiles' }).click();
    await expect(page.getByText('Cosmetics Shades, PAO & Non-Sellable Tester Stock')).toBeVisible();
  });

  test('Product 08 Bakery POS: BOM Production Batches & Custom Cake Orders', async ({ page }) => {
    await page.goto('/?edition=bakery&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Golden Crust Artisan Bakery (Demo)')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('link', { name: 'Production Batches & Yield' }).click();
    await expect(page.getByText('Bakery Production Batches, Yield & Shelf Life')).toBeVisible();
    await expect(page.getByText(/BAK-01 — BOM Production Planner/i)).toBeVisible();
    await expect(page.getByText(/BAK-04 — Outlet \/ Leftover/i)).toBeVisible();

    await page.getByRole('link', { name: 'Custom Cake Orders' }).click();
    await expect(page.getByText('Custom Cake Orders & Production Calendar')).toBeVisible();
  });

  test('Product 09 Café & Fast Food POS: Table-Free Counter Ordering & Collection Queue', async ({
    page,
  }) => {
    await page.goto('/?edition=cafe&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Kandy Brew & Bites Café (Demo)')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('link', { name: 'Quick Counter & Order Queue' }).click();
    await expect(page.getByText('Café Quick Counter Ordering & Collection Display')).toBeVisible();
    await expect(page.getByText(/CAF-03 — Instant Menu Sold-Out Controls/i)).toBeVisible();
  });

  test('Product 10 Salon & Spa POS: Appointments, Chair/Room Resources & Walk-In Queue', async ({
    page,
  }) => {
    await page.goto('/?edition=salon&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Saffron Glow Salon & Spa (Demo)')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('link', { name: 'Appointments, Resources & Queue' }).click();
    await expect(page.getByText('Salon Appointments, Chairs/Rooms & Service Billing')).toBeVisible();
    await expect(page.getByText(/SAL-02 — Service Catalogue/i)).toBeVisible();
    await expect(page.getByText(/SAL-03 — Staff Commission Statements/i)).toBeVisible();
  });

  test('Products 11 (Pharmacy) & 15 (Clinic) Dev Sandboxes: Regulatory Gate Banner & Privacy-Safe Queue', async ({
    page,
  }) => {
    await page.goto('/?edition=pharmacy&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Lanka Care Pharmacy [Fictional Dev Sandbox]')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('link', { name: 'Medicine FEFO & Dispensing [Dev]' }).click();
    await expect(page.getByText(/ISOLATED DEV\/DEMO SANDBOX — FICTIONAL DATA ONLY/i)).toBeVisible();

    await page.goto('/?edition=clinic&mode=demo');
    await page.getByLabel('Work Email').fill(POS_EMAIL);
    await page.getByLabel('Password').fill(process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Serendib Family Clinic [Fictional Dev Sandbox]')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('link', { name: 'Clinic Patients, Queue & Rx [Dev]' }).click();
    await expect(page.getByText('Privacy-Safe Waiting Queue Display')).toBeVisible();
    await expect(page.getByText(/ISOLATED DEV\/DEMO SANDBOX — FICTIONAL DATA ONLY/i)).toBeVisible();
    await expect(page.getByText(/CLN-03 — Patient Portal/i)).toBeVisible();

    // Verify Offline Sync Centre hard-blocks Healthcare editions
    await page.getByRole('link', { name: 'Offline Sync' }).click();
    await expect(page.getByText('HEALTHCARE_OFFLINE_PROHIBITED')).toBeVisible();
  });
});
