import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  retries: 0,
  use: {
    baseURL: process.env['E2E_POS_URL'] ?? 'http://localhost:5173',
    channel: process.env['CI'] ? undefined : 'chrome',
    headless: true,
    trace: 'on-first-retry',
  },
});
