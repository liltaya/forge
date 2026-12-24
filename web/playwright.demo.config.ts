import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// The browser demo as a static site: no Python service behind it.
const port = 8138;

export default defineConfig({
  ...base,
  testDir: 'e2e-demo',
  use: { ...base.use, baseURL: `http://127.0.0.1:${port}` },
  webServer: {
    command: `vite preview --mode demo --outDir dist-demo --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/`,
    timeout: 30_000,
  },
});
