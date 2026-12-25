import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/src/**/*.spec.ts',
      'packages/*/src/**/*.spec.tsx',
      'apps/pos-web/src/**/*.spec.ts',
      'apps/print-bridge/src/**/*.spec.ts',
      'tests/unit/**/*.spec.ts',
    ],
    environment: 'node',
    globals: false,
  },
});
