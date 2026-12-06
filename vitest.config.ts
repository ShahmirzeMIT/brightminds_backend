import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: { alias: { '@brightminds/shared': path.resolve(__dirname, 'shared/src/index.ts') } },
  test: {
    include: ['src/**/*.test.ts'],
    // Integration specs run with Playwright (npx playwright test), not vitest.
    exclude: ['src/tests/integration/**', 'node_modules/**'],
    environment: 'node',
  },
});
