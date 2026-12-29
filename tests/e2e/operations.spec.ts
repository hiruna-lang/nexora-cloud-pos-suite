import { expect, test } from '@playwright/test';

test('operations sections and incident audit on an isolated test server', async ({ page }) => {
  test.skip(
    !process.env['RUN_LIVE_E2E'] ||
      !process.env['SEED_SUPER_ADMIN_EMAIL'] ||
      !process.env['SEED_SUPER_ADMIN_PASSWORD'],
    'Requires local seeded credentials',
  );
  await page.goto(process.env['E2E_ADMIN_URL'] ?? 'http://localhost:5174');
  await page.getByLabel('Nexora Staff Email').fill(process.env['SEED_SUPER_ADMIN_EMAIL']!);
  await page.getByLabel('Password').fill(process.env['SEED_SUPER_ADMIN_PASSWORD']!);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Sign In to Control Plane').click();
  for (const name of ['Tenant Allocation', 'Provisioning Jobs', 'Incidents & Maintenance']) {
    await button(name).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  await button('New event').click();
  const server = page.getByLabel('Affected server');
  const fixture = server.locator('option').filter({ hasText: '.example.test ? DEMO' }).first();
  await expect(fixture).toBeAttached();
  await server.selectOption((await fixture.getAttribute('value')) ?? '');
  const title = 'Browser incident ' + Date.now();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Severity').selectOption('LOW');
  await page.getByLabel('Impact').fill('Local acceptance fixture only');
  page.on('dialog', (dialog) => dialog.accept());
  await button('Record event').click();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.getByLabel('Search records').fill(title);
  await expect(button('Details')).toHaveCount(1);
  await button('Details').click();
  await page.getByLabel('New status').selectOption('INVESTIGATING');
  await page.getByLabel('Action note').fill('Checking test logs');
  await button('Update status').click();
  await expect(button('Details')).toBeVisible();
  await button('Details').click();
  await expect(page.getByText(/Checking test logs/)).toBeVisible();
});
