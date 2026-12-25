import { expect, test } from '@playwright/test';

const demoPortalUrl = process.env['E2E_DEMO_URL'] ?? 'http://localhost:5175';
const runPortalTests = Boolean(process.env['RUN_DEMO_PORTAL_E2E'] || process.env['RUN_LIVE_E2E']);

const productDefinitions = [
  ['restaurant', 'Restaurant POS', 'Food & Hospitality', ['Kitchen display', 'table management']],
  ['retail', 'Retail POS', 'General Retail', ['Barcode checkout', 'loyalty']],
  ['fashion', 'Clothing & Fashion POS', 'Apparel & Footwear', ['size and colour variants']],
  ['supermarket', 'Supermarket POS', 'Grocery & Mini-Marts', ['Barcode checkout', 'FEFO']],
  ['hardware', 'Hardware POS', 'Construction & Electrical', ['quotations']],
  ['mobile', 'Mobile & Electronics POS', 'Phones & Computing', ['IMEI']],
  ['wholesale', 'Wholesale POS', 'Distribution & B2B', ['dispatch']],
  ['bakery', 'Bakery POS', 'Bakery & Pastry', ['recipes']],
  ['cafe', 'Café & Fast Food POS', 'Quick-Service Food', ['order queue']],
  ['salon', 'Salon & Spa POS', 'Beauty & Wellness', ['appointments']],
  ['pharmacy', 'Pharmacy POS', 'Healthcare Retail', ['fictional sandbox']],
  ['auto-parts', 'Auto Parts POS', 'Automotive Spare Parts', ['fitment']],
  ['bookshop', 'Bookshop POS', 'Books & Stationery', ['ISBN']],
  ['cosmetics', 'Cosmetics POS', 'Beauty & Fragrance', ['shade variants']],
  ['clinic', 'Clinic & Dispensary Management System', 'Private Healthcare', ['fictional data']],
] as const;

const catalogResponse = {
  company: 'Nexora Digital Solutions',
  suiteName: 'Nexora Cloud POS Suite',
  products: productDefinitions.map(([code, name, category, keyFeatures], index) => {
    const healthcare = code === 'pharmacy' || code === 'clinic';
    const demoAvailable = code === 'retail';
    return {
      order: index + 1,
      code,
      name,
      category,
      icon: 'Store',
      shortDescription: `Approved details for ${name}.`,
      keyFeatures: [...keyFeatures],
      readinessStatus: healthcare ? 'IN_DEVELOPMENT' : demoAvailable ? 'AVAILABLE' : 'TESTING',
      demoAvailable,
      requiresHealthcareBoundary: healthcare,
      supportedVersion: '0.1.0',
      demoLaunchUrl: demoAvailable
        ? 'http://localhost:5173/?edition=retail&mode=demo'
        : null,
    };
  }),
};

test.describe('Demo Portal customer experience', () => {
  test.skip(
    !runPortalTests,
    'Set RUN_DEMO_PORTAL_E2E=1 and start the Demo Portal Vite server to run these deterministic browser tests.',
  );

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/public/demo-portal/catalog', async (route) => {
      await route.fulfill({ json: catalogResponse });
    });
  });

  test('searches and filters the API-driven catalogue while keeping demo availability honest', async ({
    page,
  }) => {
    await page.goto(demoPortalUrl);
    await expect(page.getByRole('heading', { name: 'Retail POS' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Launch public demo' })).toHaveAttribute(
      'href',
      'http://localhost:5173/?edition=retail&mode=demo',
    );
    await expect(
      page.getByRole('button', { name: 'Healthcare access restricted' }),
    ).toHaveCount(2);
    await expect(
      page.getByRole('button', { name: 'Request private trial' }),
    ).toHaveCount(13);

    await page.getByLabel('Search products and features').fill('barcode');
    await expect(page.getByText('Showing 2 of 15 products')).toBeVisible();
    await page.getByLabel('Business category').selectOption('General Retail');
    await expect(page.getByText('Showing 1 of 15 products')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Retail POS' })).toBeVisible();
  });

  test('opens an API-backed edition page and compares catalogue-listed features', async ({ page }) => {
    await page.goto(demoPortalUrl);
    await page.getByRole('link', { name: 'Retail POS' }).click();
    await expect(page).toHaveURL(/\/products\/retail$/);
    await expect(page.getByRole('heading', { name: 'Retail POS' })).toBeVisible();
    await expect(page.getByText('Catalogue-listed features')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Launch public demo' })).toHaveAttribute(
      'href',
      'http://localhost:5173/?edition=retail&mode=demo',
    );
    await page.getByRole('link', { name: 'Request private trial' }).click();
    await expect(page.getByRole('dialog', { name: 'Request private trial — Retail POS' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.getByLabel('Compare Retail POS').check();
    await page.getByLabel('Compare Restaurant POS').check();
    const comparison = page.getByRole('table', { name: 'Live catalogue feature comparison' });
    await expect(comparison).toBeVisible();
    await expect(comparison.getByText('Barcode checkout')).toBeVisible();
    await expect(comparison.getByText('Not listed').first()).toBeVisible();
    await expect(page.getByText(/plans and prices are not published/i)).toBeVisible();
  });

  test('matches questionnaire needs only against features listed by the live catalogue', async ({
    page,
  }) => {
    await page.goto(demoPortalUrl);
    await page.getByLabel('Business needs category').selectOption('General Retail');
    await page.getByLabel('Barcode checkout').check();
    await page.getByRole('button', { name: 'Find possible catalogue matches' }).click();
    await expect(
      page.getByText(/possible catalogue matches only — confirm edition\/module compatibility/i),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Retail POS' }).last()).toBeVisible();
  });

  test('searches customer help and offers an explicit no-results state', async ({ page }) => {
    await page.goto(demoPortalUrl);
    const helpSearch = page.getByRole('searchbox', { name: 'Search customer help' });
    await helpSearch.fill('printer');
    await expect(
      page.getByText('How do I set up a receipt or kitchen printer?'),
    ).toBeVisible();
    await expect(
      page.getByText('What happens after I request a private trial?'),
    ).toHaveCount(0);

    await helpSearch.fill('not-a-real-topic');
    await expect(page.getByText(/No help articles match this search/)).toBeVisible();
    await page.getByRole('button', { name: 'Clear Search customer help' }).click();
    await expect(page.getByText('What happens after I request a private trial?')).toBeVisible();
  });

  test('does not show bundled product content when the live catalogue is unavailable', async ({
    page,
  }) => {
    let attempts = 0;
    await page.unroute('**/api/v1/public/demo-portal/catalog');
    await page.route('**/api/v1/public/demo-portal/catalog', async (route) => {
      attempts += 1;
      if (attempts <= 2) {
        await route.fulfill({
          status: 503,
          json: { statusCode: 503, message: 'Catalogue unavailable' },
        });
        return;
      }
      await route.fulfill({ json: catalogResponse });
    });

    await page.goto(demoPortalUrl);
    await expect(page.getByText('Live catalogue is unavailable', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Restaurant POS' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Request private trial' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Retry catalogue' }).click();
    await expect(page.getByRole('heading', { name: 'Restaurant POS' })).toBeVisible();
    expect(attempts).toBe(3);
  });

  test('validates trial fields, handles a successful request once, and distinguishes receipt from activation', async ({
    page,
  }) => {
    let requestCount = 0;
    let submittedPayload: unknown;
    let releaseResponse: (() => void) | undefined;
    const responseGate = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    await page.route('**/api/v1/public/demo-portal/trial-requests', async (route) => {
      requestCount += 1;
      submittedPayload = route.request().postDataJSON();
      await responseGate;
      await route.fulfill({
        json: {
          requestId: '5d9d90d8-04c6-4378-ae68-c6c48f0a52e3',
          status: 'RECEIVED',
          message: 'Your request has been received.',
        },
      });
    });

    await page.goto(demoPortalUrl);
    await page.getByRole('button', { name: 'Request private trial' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeFocused();
    await page.getByLabel('Business name').fill('Kandy Corner Shop');
    await page.getByLabel('Contact person').fill('Nimal Perera');
    await page.getByLabel('Sri Lankan telephone').fill('123');
    await page.getByLabel('Work email').fill('nimal@example.lk');
    await page.getByLabel(/I consent/).check();
    await page.getByLabel('Requested duration').selectOption('custom');
    await page.getByLabel('Custom duration in days').fill('31');
    await page.getByRole('button', { name: 'Submit trial request' }).click();
    await expect(page.getByText('Invalid Sri Lankan telephone number')).toBeVisible();
    await expect(page.getByText('Enter a whole number from 1 to 30 days.')).toBeVisible();
    expect(requestCount).toBe(0);

    await page.getByLabel('Sri Lankan telephone').fill('0771234567');
    await page.getByLabel('Custom duration in days').fill('21');
    const formSubmitButton = page.locator('form button[type="submit"]');
    await formSubmitButton.click();
    try {
      await expect(formSubmitButton).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Cancel' })).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Close dialog' })).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeVisible();
    } finally {
      releaseResponse?.();
    }
    expect(requestCount).toBe(1);
    expect(submittedPayload).toMatchObject({ durationDays: 21 });
    await expect(page.getByText('Trial request received', { exact: true })).toBeVisible();
    await expect(
      page.getByText('This confirms receipt of your request, not trial activation.'),
    ).toBeVisible();
    expect(requestCount).toBe(1);
    await expect(page.getByRole('button', { name: 'Submit trial request' })).toHaveCount(0);
  });

  test('shows a service submission failure and permits a deliberate retry', async ({ page }) => {
    let requestCount = 0;
    await page.route('**/api/v1/public/demo-portal/trial-requests', async (route) => {
      requestCount += 1;
      if (requestCount === 1) {
        await route.fulfill({
          status: 503,
          json: { statusCode: 503, message: 'Trial request service unavailable' },
        });
        return;
      }
      await route.fulfill({
        json: {
          requestId: '5d9d90d8-04c6-4378-ae68-c6c48f0a52e3',
          status: 'RECEIVED',
          message: 'Your request has been received.',
        },
      });
    });

    await page.goto(demoPortalUrl);
    await page.getByRole('button', { name: 'Request private trial' }).first().click();
    await page.getByLabel('Business name').fill('Kandy Corner Shop');
    await page.getByLabel('Contact person').fill('Nimal Perera');
    await page.getByLabel('Sri Lankan telephone').fill('0771234567');
    await page.getByLabel('Work email').fill('nimal@example.lk');
    await page.getByLabel(/I consent/).check();
    await page.getByRole('button', { name: 'Submit trial request' }).click();
    await expect(page.getByText('We could not submit your request')).toBeVisible();
    await expect(page.getByText('Trial request service unavailable')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit trial request' })).toBeEnabled();
    await page.getByRole('button', { name: 'Submit trial request' }).click();
    await expect(page.getByText('Trial request received', { exact: true })).toBeVisible();
    expect(requestCount).toBe(2);
  });

  test('does not invite resubmission when the request connection outcome is unknown', async ({
    page,
  }) => {
    await page.route('**/api/v1/public/demo-portal/trial-requests', async (route) => {
      await route.abort('failed');
    });

    await page.goto(demoPortalUrl);
    await page.getByRole('button', { name: 'Request private trial' }).first().click();
    await page.getByLabel('Business name').fill('Kandy Corner Shop');
    await page.getByLabel('Contact person').fill('Nimal Perera');
    await page.getByLabel('Sri Lankan telephone').fill('0771234567');
    await page.getByLabel('Work email').fill('nimal@example.lk');
    await page.getByLabel(/I consent/).check();
    await page.getByRole('button', { name: 'Submit trial request' }).click();

    await expect(page.getByText('Request status is unknown', { exact: true })).toBeVisible();
    await expect(page.getByText(/request may still have reached the service/i)).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Status unknown — contact support' }),
    ).toBeDisabled();
  });

  test('rejects an unsafe trial workspace destination', async ({ page }) => {
    await page.route('**/api/v1/public/demo-portal/trial-invite/unsafe-token', async (route) => {
      await route.fulfill({
        json: {
          businessName: 'Fictional Sample Shop',
          subdomain: 'sample',
          productCode: 'retail',
          productName: 'Retail POS',
          status: 'ACTIVE',
          expiresAt: '2027-01-01T00:00:00.000Z',
          maxRecords: 5000,
          isHealthcareSampleOnly: false,
          workspaceUrl: 'https://untrusted.example.invalid/',
        },
      });
    });

    await page.goto(`${demoPortalUrl}/?trialToken=unsafe-token`);
    await expect(page.getByText(/does not have a safe workspace address/i)).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Open Private Trial Workspace' }),
    ).toHaveCount(0);
  });

  test('closes the trial dialog with Escape and returns keyboard focus to its trigger', async ({
    page,
  }) => {
    await page.goto(demoPortalUrl);
    const trialButton = page.getByRole('button', { name: 'Request private trial' }).first();
    await trialButton.click();
    await expect(page.getByRole('dialog')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(trialButton).toBeFocused();
  });

  test('shows an expired invitation without offering a workspace link', async ({ page }) => {
    await page.route('**/api/v1/public/demo-portal/trial-invite/expired-token', async (route) => {
      await route.fulfill({
        json: {
          businessName: 'Fictional Sample Shop',
          subdomain: 'sample',
          productCode: 'retail',
          productName: 'Retail POS',
          status: 'EXPIRED',
          expiresAt: '2026-01-01T00:00:00.000Z',
          maxRecords: 5000,
          isHealthcareSampleOnly: false,
          workspaceUrl: null,
        },
      });
    });

    await page.goto(`${demoPortalUrl}/?trialToken=expired-token`);
    await expect(page.getByText('EXPIRED', { exact: true })).toBeVisible();
    await expect(page.getByText(/invitation has expired/i)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Private Trial Workspace' })).toHaveCount(0);
  });

  test('keeps the portal usable at a narrow mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(demoPortalUrl);
    await expect(page.getByRole('heading', { name: 'Cloud POS products for Sri Lankan businesses' })).toBeVisible();
    await expect(page.getByLabel('Search products and features')).toBeVisible();
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(pageWidth).toBeLessThanOrEqual(375);
  });
});
