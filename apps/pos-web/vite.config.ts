import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@nexora/configuration': path.resolve(__dirname, '../../packages/configuration/src/index.ts'),
      '@nexora/money': path.resolve(__dirname, '../../packages/money/src/index.ts'),
      '@nexora/permissions': path.resolve(__dirname, '../../packages/permissions/src/index.ts'),
      '@nexora/types': path.resolve(__dirname, '../../packages/types/src/index.ts'),
      '@nexora/ui': path.resolve(__dirname, '../../packages/ui/src/index.tsx'),
      '@nexora/utilities': path.resolve(__dirname, '../../packages/utilities/src/index.ts'),
      '@nexora/validation': path.resolve(__dirname, '../../packages/validation/src/index.ts'),
    },
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'],
        },
      },
    },
  },
});
