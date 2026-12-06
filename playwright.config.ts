import { defineConfig } from '@playwright/test';
import dotenv from 'dotenv';

// Test env comes from .env.test, NOT .env (which holds real Firebase + SMTP credentials).
const testEnv = dotenv.config({ path: '.env.test' }).parsed ?? {};
const PORT = testEnv.PORT ?? '4100';

export default defineConfig({
  testDir: './src/tests/integration/specs',
  testMatch: '**/*.int.test.ts',
  globalSetup: './src/tests/integration/config/global-setup.ts',
  workers: 1, // all specs share one emulator dataset
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}/api/v1/`,
    extraHTTPHeaders: { 'Content-Type': 'application/json' },
  },
  webServer: {
    command: 'npx tsx src/server.ts',
    url: `http://127.0.0.1:${PORT}/api/v1/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    // Explicit values win over .env (dotenv never overrides an already-set variable).
    env: { ...(process.env as Record<string, string>), ...testEnv },
  },
});
