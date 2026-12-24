import { defineConfig } from '@playwright/test';

// Starts its own server on a separate port and database, so a running session is
// left alone.
const port = 8137;

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ['--ignore-gpu-blocklist'],
    },
  },
  webServer: {
    command: `forge serve --port ${port} --database test-results/e2e.db`,
    url: `http://127.0.0.1:${port}/health`,
    timeout: 60_000,
  },
});
