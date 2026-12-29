import { expect, test, type Page } from '@playwright/test';

/**
 * Browser acceptance for the commercial lifecycle (SA-09 to SA-17) and POS finance
 * (POS-10, POS-13, POS-18 to POS-23, POS-27). It creates records: run it against test databases.
 */
const POS_EMAIL = process.env['E2E_POS_EMAIL'] ?? 'owner@demo.nexorapos.lk';
const POS_PASSWORD = process.env['SEED_DEMO_PASSWORD'] ?? 'DemoRestaurant#2026';
const ADMIN_URL = process.env['E2E_ADMIN_URL'] ?? 'http://localhost:5174';
const run = Date.now().toString().slice(-7);

async function signInPos(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await page.getByLabel('Work Email').fill(POS_EMAIL);
  await page.getByLabel('Password').fill(POS_PASSWORD);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByRole('link', { name: 'Expenses' })).toBeVisible({ timeout: 15_000 });
}

test.describe('Commercial lifecycle and POS finance', () => {
  test.skip(!process.env['RUN_LIVE_E2E'], 'Set RUN_LIVE_E2E=1 with the full stack running.');

  test('sells a plan: price, quotation, contract, credit, renewal and report', async ({ page }) => {
    const email = process.env['SEED_SUPER_ADMIN_EMAIL'];
    const password = process.env['SEED_SUPER_ADMIN_PASSWORD'];
    test.skip(!email || !password, 'Super Admin credentials are not configured.');
    await page.goto(ADMIN_URL);
    await page.getByLabel('Nexora Staff Email').fill(email!);
    await page.getByLabel('Password').fill(password!);
    await page.getByRole('button', { name: 'Sign In to Control Plane' }).click();
    await expect(page.getByText('Control-Plane Overview (Live Database)')).toBeVisible();

    await page.getByRole('button', { name: 'Plans & Pricing' }).click();
    await page.getByRole('button', { name: '+ New Offering' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Code').fill(`E2E-${run}`);
    await dialog.getByLabel('Name').fill(`E2E Plan ${run}`);
    await dialog.getByLabel('Description').fill('Browser test plan');
    await dialog.getByLabel('Recurring (LKR)').fill('60000.00');
    await dialog.getByRole('button', { name: 'Create Offering' }).click();
    await expect(page.getByText('Offering created')).toBeVisible();
    await expect(page.getByRole('row', { name: new RegExp(`E2E-${run}`) })).toContainText('60,000');

    await page.getByRole('button', { name: 'Quotations' }).click();
    await page.getByRole('button', { name: '+ New Quotation' }).click();
    // Only a client of the plan's edition is offered this plan, so look for one
    const clientSelect = dialog.getByLabel('Client or lead');
    const planSelect = dialog.getByLabel('Plan');
    const planLabel = `Retail POS — E2E Plan ${run}`;
    const clientCount = await clientSelect.locator('optgroup[label="Clients"] option').count();
    for (let i = 1; i <= clientCount; i += 1) {
      await clientSelect.selectOption({ index: i });
      if ((await planSelect.locator('option').allTextContents()).includes(planLabel)) break;
    }
    await planSelect.selectOption({ label: planLabel });
    await dialog.getByLabel('Discount (LKR)').fill('5000.00');
    await dialog.getByRole('button', { name: 'Save Quotation' }).click();
    const quote = page.locator('tbody tr').first();
    await expect(quote).toContainText('55,000');
    await quote.getByRole('button', { name: 'Approve' }).click();
    await quote.getByRole('button', { name: 'Accept' }).click();
    await dialog.getByLabel('Contract reference').fill(`CT-${run}`);
    await dialog.getByRole('button', { name: 'Create Contract & Subscription' }).click();
    await expect(page.getByText('Contract, subscription and first invoice created.')).toBeVisible();

    await page.getByRole('button', { name: 'Subscriptions & Contracts' }).click();
    await expect(page.getByText(`CT-${run}`).first()).toBeVisible();

    await page.getByRole('button', { name: 'Nexora Invoices & Pay' }).click();
    await page.getByRole('button', { name: 'Credit', exact: true }).first().click();
    await dialog.getByLabel('Amount (LKR)').fill('1000.00');
    await dialog.getByLabel('Reason').fill('Browser test credit');
    await dialog.getByRole('button', { name: 'Issue Credit' }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole('button', { name: 'Commercial Reports' }).click();
    await expect(page.getByText('Outstanding by age')).toBeVisible();
    await expect(page.getByText('Renewals due within 90 days')).toBeVisible();
  });

  test('records an expense, reads finance tabs and runs a saved report', async ({ page }) => {
    await signInPos(page);
    await page.getByRole('link', { name: 'Expenses' }).click();
    await page.getByLabel('Description', { exact: false }).first().fill(`E2E expense ${run}`);
    await page.getByLabel(/^Amount/).first().fill('1250.00');
    await page.getByRole('button', { name: /Record Expense|Submit/ }).click();
    await expect(page.getByRole('row', { name: new RegExp(`E2E expense ${run}`) })).toBeVisible();

    await page.getByRole('link', { name: 'Finance & Settlement' }).click();
    await expect(page.getByText('Customers owe us')).toBeVisible();
    await page.getByRole('tab', { name: 'Cash Flow & Margin' }).click();
    await expect(page.getByText('Approved expenses')).toBeVisible();
    await page.getByRole('tab', { name: 'Payment Settlement' }).click();
    await expect(page.getByText('Payments not yet settled')).toBeVisible();
    await page.getByRole('tab', { name: 'Report Builder' }).click();
    await page.getByLabel('Report name').fill(`E2E report ${run}`);
    await page.getByRole('button', { name: 'Save Report' }).click();
    await expect(page.getByRole('button', { name: `E2E report ${run}`, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Run Report' }).click();
    await expect(page.getByText(/No sales found|Net sales/).last()).toBeVisible();
  });

  test('schedules a branch price and sells at the server total, then prints A4', async ({
    page,
  }) => {
    await signInPos(page);
    await page.getByRole('link', { name: 'Cash Register' }).click();
    const openShift = page.getByRole('button', { name: /^Open .*Shift/ });
    await expect(openShift.or(page.getByLabel(/Counted Actual Cash/))).toBeVisible();
    if (await openShift.isVisible()) await openShift.click();
    await expect(page.getByLabel(/Counted Actual Cash/)).toBeVisible();

    await page.getByRole('link', { name: 'Products' }).click();
    const kottu = page.getByRole('row', { name: /Chicken Kottu Roti/ }).first();
    await kottu.getByRole('button', { name: 'Price' }).click();
    const priceDialog = page.getByRole('dialog');
    const price = `${1200 + Number(run.slice(-3))}.00`;
    await priceDialog.getByLabel(/Selling price/).fill(price);
    await priceDialog.getByLabel('When').selectOption('SCHEDULE');
    await priceDialog.getByLabel('Starts').fill('2026-01-01T00:00');
    await priceDialog.getByRole('button', { name: 'Save Price' }).click();
    await expect(priceDialog).toBeHidden();
    const shown = Number(price).toLocaleString('en-US', { minimumFractionDigits: 2 });
    await expect(kottu).toContainText(shown);

    await page.getByRole('link', { name: 'POS Terminal' }).click();
    await page.getByText('Chicken Kottu Roti').first().click();
    const quoted = page.waitForResponse(
      (r) =>
        r.url().endsWith('/sales/quote') &&
        r.ok() &&
        (r.request().postData() ?? '').includes('"quantityDecimal":"2"'),
    );
    await page.getByRole('button', { name: '+', exact: true }).click();
    const totals = (await (await quoted).json()) as { grandTotalMinor: number };
    expect(totals.grandTotalMinor).toBeGreaterThanOrEqual(Math.round(Number(price) * 100) * 2);
    await page.getByRole('button', { name: /\[F8\]/ }).click();
    await page.getByRole('button', { name: 'Confirm & Complete Sale' }).click();
    await expect(page.getByText('Server-Confirmed Transaction')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();

    await page.getByRole('link', { name: 'Sales & Returns' }).click();
    await page.getByRole('button', { name: 'Print A4' }).first().click();
    await expect(page.frameLocator('iframe').getByText('Subtotal')).toBeVisible();

    // Leave the shared price as it was
    await page.goto('/products');
    const scheduled = page.getByRole('row').filter({ hasText: shown });
    await scheduled.getByRole('button', { name: 'Cancel' }).click();
    await expect(scheduled.getByRole('button', { name: 'Cancel' })).toHaveCount(0);

    await page.goto('/settings');
    await expect(page.getByText('Documents, Numbering & Cash Difference')).toBeVisible();
  });

  test('holds a bill, resumes it and splits the payment', async ({ page }) => {
    await signInPos(page);
    await page.getByRole('link', { name: 'Cash Register' }).click();
    const openShift = page.getByRole('button', { name: /^Open .*Shift/ });
    await expect(openShift.or(page.getByLabel(/Counted Actual Cash/))).toBeVisible();
    if (await openShift.isVisible()) await openShift.click();
    await expect(page.getByLabel(/Counted Actual Cash/)).toBeVisible();

    await page.getByRole('link', { name: 'POS Terminal' }).click();
    // Not the item whose price another test changes
    await page.getByText('Lamprais').first().click();
    const held = page.waitForResponse((r) => r.url().endsWith('/sales/checkout') && r.ok());
    await page.getByRole('button', { name: /Hold/ }).first().click();
    const { data } = (await (await held).json()) as { data: { saleNumber: string } };
    const close = page.getByRole('dialog').getByRole('button', { name: 'Close' }).last();
    if (await close.isVisible()) await close.click();
    await page.getByRole('button', { name: 'Held Bills' }).click();
    const heldRow = page.getByRole('listitem').filter({ hasText: data.saleNumber });
    await heldRow.getByRole('button', { name: 'Resume' }).click();
    await page.getByRole('button', { name: /\[F8\]/ }).click();
    await page.getByLabel('Split with').selectOption('CARD');
    await page.getByLabel(/^Amount/).fill('100.00');
    await page.getByRole('button', { name: 'Confirm & Complete Sale' }).click();
    await expect(page.getByText('Server-Confirmed Transaction')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
    await page.getByRole('button', { name: 'Held Bills' }).click();
    await expect(heldRow).toHaveCount(0);
  });

  test('dispatches part of a trade order and invoices the delivery', async ({ page }) => {
    await signInPos(page, '?edition=hardware&mode=demo');
    await page.getByRole('link', { name: 'Cash Register' }).click();
    const openShift = page.getByRole('button', { name: /^Open .*Shift/ });
    await expect(openShift.or(page.getByLabel(/Counted Actual Cash/))).toBeVisible();
    if (await openShift.isVisible()) await openShift.click();
    await expect(page.getByLabel(/Counted Actual Cash/)).toBeVisible();

    await page.getByRole('link', { name: /Quotations/ }).click();
    await page.getByRole('button', { name: /New Material/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Item 1').selectOption({ index: 1 });
    await dialog.getByLabel('Quantity').fill('2');
    const created = page.waitForResponse((r) => r.url().endsWith('/trade/quotations') && r.ok());
    await dialog.getByRole('button', { name: 'Create Quotation' }).click();
    const quote = (await (await created).json()) as { quotationNumber: string };
    const quoteRow = page.getByRole('row').filter({ hasText: quote.quotationNumber });
    await quoteRow.getByRole('button', { name: 'Approve' }).click();
    await quoteRow.getByRole('button', { name: 'Convert to SO' }).click();
    await dialog.getByLabel('Deliver on').fill('2027-01-15');
    await dialog.getByLabel('Delivery route').fill('Kandy');
    const converted = page.waitForResponse((r) => r.url().endsWith('/convert') && r.ok());
    await dialog.getByRole('button', { name: 'Save' }).click();
    const order = (await (await converted).json()) as { orderNumber: string };

    const orderRow = page
      .getByRole('row')
      .filter({ hasText: order.orderNumber })
      .filter({ has: page.getByRole('button', { name: 'Dispatch' }) });
    await expect(orderRow).toContainText('Due 15/01/2027, Kandy');
    await orderRow.getByRole('button', { name: 'Picking List' }).click();
    await expect(page.frameLocator('iframe').getByText('Picking List')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).first().click();
    await orderRow.getByRole('button', { name: 'Dispatch' }).click();
    await dialog.getByLabel(/left\)/).fill('1');
    await dialog.getByRole('button', { name: /Deduct Stock/ }).click();
    await expect(orderRow).toContainText('PARTIALLY_DELIVERED');
    await orderRow.getByRole('button', { name: 'Create Invoice' }).click();
    await dialog.getByRole('button', { name: 'Issue Invoice' }).click();
    await expect(orderRow.getByRole('button', { name: 'Invoice A4' })).toBeVisible();
    await expect(orderRow.getByRole('button', { name: 'Create Invoice' })).toHaveCount(0);

    await page.goto('/trade/accounts');
    await page.getByRole('button', { name: 'Issue Warranty' }).click();
    await expect(dialog.getByLabel(/Sold item/).locator('option')).not.toHaveCount(1);
    await dialog.getByLabel(/Sold item/).selectOption({ index: 1 });
    await dialog.getByLabel(/Serial/).fill(`W-${run}`);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('row').filter({ hasText: `W-${run}` })).toContainText('ACTIVE');
    await page.getByRole('button', { name: 'Record Cheque' }).click();
    await dialog.getByLabel('Customer').selectOption({ index: 1 });
    await dialog.getByLabel('Bank').fill('Test Bank');
    await dialog.getByLabel('Cheque number').fill(run);
    await dialog.getByLabel(/Amount/).fill('100.00');
    await dialog.getByLabel('Cheque date').fill('2027-01-20');
    await dialog.getByRole('button', { name: 'Save' }).click();
    const cheque = page.getByRole('row').filter({ hasText: run }).filter({ hasText: 'Test Bank' });
    await cheque.getByRole('button', { name: 'Bounced' }).click();
    await expect(cheque).toContainText('BOUNCED');
  });

  test('stores a beauty profile and adjusts loyalty points', async ({ page }) => {
    await signInPos(page, '?edition=cosmetics&mode=demo');
    await page.getByRole('link', { name: /Shades/ }).click();
    const dialog = page.getByRole('dialog');
    await page.getByRole('button', { name: 'Add or Update Profile' }).click();
    await expect(dialog.getByLabel('Customer', { exact: false }).first()).toBeVisible();
    await dialog.locator('select').first().selectOption({ index: 1 });
    await dialog.getByLabel(/agree/).selectOption('yes');
    await dialog.getByLabel(/shades/).fill(`Rose ${run}, Coral`);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(`Rose ${run}, Coral`)).toBeVisible();

    await page.getByRole('link', { name: 'Customers' }).click();
    await page.getByRole('button', { name: 'Points' }).first().click();
    await dialog.getByLabel(/Points to add/).fill('5');
    await dialog.getByLabel('Reason').fill('Browser test');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
  });

  test('sells and settles a consignment', async ({ page }) => {
    await signInPos(page, '?edition=bookshop&mode=demo');
    await page.getByRole('link', { name: /Consignment/ }).click();
    await page.getByRole('button', { name: 'Receive Publisher Consignment' }).click();
    const received = page.waitForResponse((r) => r.url().endsWith('/consignments/receive') && r.ok());
    await page.getByRole('button', { name: 'Record Consignment' }).click();
    const lot = (await (await received).json()) as { consignmentRef: string };
    const row = page.getByRole('row').filter({ hasText: lot.consignmentRef });
    const act = async (name: string, copies: string) => {
      await row.getByRole('button', { name, exact: true }).click();
      await page.getByRole('dialog').getByLabel(/Copies/).fill(copies);
      await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
    };
    await act('Sold', '3');
    await act('Return', '2');
    await expect(row).toContainText('25 / 3 / 2');
    await act('Settle', '3');
    await expect(row.getByRole('button', { name: 'Settle' })).toBeDisabled();
  });

  test('records a supermarket stock loss', async ({ page }) => {
    await signInPos(page, '?edition=supermarket&mode=demo');
    await page.getByRole('link', { name: /FEFO/ }).click();
    const item = page.locator('#loss-item');
    // Item 1 of this branch's list is stocked by the demo seed
    await item.selectOption({ index: 1 });
    await page.getByLabel('Quantity').fill('1');
    await page.getByLabel('Reason').fill('Torn packet');
    await page.getByRole('button', { name: 'Record Loss' }).click();
    await expect(page.getByText('Stock loss recorded.')).toBeVisible();
  });

  test('voids a held bill with a manager and sets a PLU', async ({ page }) => {
    await signInPos(page, '?edition=supermarket&mode=demo');
    await page.getByRole('link', { name: 'Cash Register' }).click();
    const openShift = page.getByRole('button', { name: /^Open .*Shift/ });
    await expect(openShift.or(page.getByLabel(/Counted Actual Cash/))).toBeVisible();
    if (await openShift.isVisible()) await openShift.click();
    await expect(page.getByLabel(/Counted Actual Cash/)).toBeVisible();
    await page.getByRole('link', { name: 'POS Terminal' }).click();
    await page.getByText('Lamprais').first().click();
    const held = page.waitForResponse((r) => r.url().endsWith('/sales/checkout') && r.ok());
    await page.getByRole('button', { name: /Hold/ }).first().click();
    const { data } = (await (await held).json()) as { data: { saleNumber: string } };
    const close = page.getByRole('dialog').getByRole('button', { name: 'Close' }).last();
    if (await close.isVisible()) await close.click();
    await page.getByRole('button', { name: 'Held Bills' }).click();
    const row = page.getByRole('listitem').filter({ hasText: data.saleNumber });
    await row.getByRole('button', { name: 'Void' }).click();
    await page.getByLabel('Manager email').fill(POS_EMAIL);
    await page.getByLabel(/Manager password/).fill(POS_PASSWORD);
    await page.getByLabel('Reason').fill('Browser test');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(row).toHaveCount(0);

    await page.goto('/supermarket/ops');
    await page.getByRole('button', { name: /Set PLU/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Product').locator('option')).not.toHaveCount(1);
    await dialog.getByLabel('Product').selectOption({ index: 1 });
    await dialog.getByLabel('Department').fill('Deli');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
  });

  test('creates a school booklist', async ({ page }) => {
    const dialog = page.getByRole('dialog');
    await signInPos(page, '?edition=bookshop&mode=demo');
    await page.goto('/bookshop/catalogue');
    await page.getByRole('button', { name: 'New Booklist' }).click();
    await dialog.getByLabel('Code').fill(`BL-${run}`);
    await dialog.getByLabel('Name').fill(`Grade 5 ${run}`);
    await dialog.getByLabel('Grade').fill('5');
    await dialog.getByLabel('Academic year').fill('2027');
    await expect(dialog.getByLabel('Book 1', { exact: false }).first().locator('option')).not.toHaveCount(1);
    await dialog.getByLabel('Book 1', { exact: false }).first().selectOption({ index: 1 });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(`Grade 5 ${run}`)).toBeVisible();
  });

  test('sets shade details', async ({ page }) => {
    const dialog = page.getByRole('dialog');
    await signInPos(page, '?edition=cosmetics&mode=demo');
    await page.goto('/cosmetics/ops');
    await page.getByRole('button', { name: 'Set Shade Details' }).click();
    await expect(dialog.getByLabel('Product').locator('option')).not.toHaveCount(1);
    await dialog.getByLabel('Product').selectOption({ index: 1 });
    await dialog.getByLabel('Shade name').fill(`Coral ${run}`);
    await dialog.getByLabel(/Shade colour/).fill('#FF7F50');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(`Coral ${run}`).first()).toBeVisible();
  });

  test('marks down a collection', async ({ page }) => {
    const dialog = page.getByRole('dialog');
    await signInPos(page, '?edition=fashion&mode=demo');
    await page.goto('/fashion/matrix');
    await page.getByRole('button', { name: 'Markdown' }).first().click();
    await dialog.getByLabel(/Percent off/).fill('15');
    const saved = page.waitForResponse((r) => r.url().endsWith('/markdown') && r.ok());
    await dialog.getByRole('button', { name: 'Save' }).click();
    await saved;
    await expect(dialog).toBeHidden();
  });
});
