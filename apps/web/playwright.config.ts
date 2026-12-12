import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  globalSetup: './tests/setup.ts',
  timeout: 40_000,
  workers: 2,
  use: {
    baseURL: 'http://127.0.0.1:5181',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: 'retain-on-failure',
  },
});
