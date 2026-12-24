// Takes screenshots of the running application, never of mock-ups.
//   forge serve
//   node scripts/capture.mjs <output directory> [name ...]
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const [directory = 'shots', ...only] = process.argv.slice(2);
const base = process.env.FORGE_URL ?? 'http://127.0.0.1:8000';

const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const SHOTS = {
  overview: { hash: '#/overview' },
  selected: { hash: '#/overview', act: (page) => page.getByLabel('Equipment').getByRole('button', { name: /^P-401/ }).click() },
  press: { hash: '#/overview', act: (page) => page.getByLabel('Equipment').getByRole('button', { name: /^PR-301/ }).click() },
  temperature: { hash: '#/overview', act: (page) => press(page, 'Temperature') },
  energy: { hash: '#/overview', act: (page) => press(page, 'Power') },
  flow: { hash: '#/overview', act: (page) => press(page, 'Flow') },
  isometric: { hash: '#/overview', act: (page) => press(page, 'Isometric') },
  walk: { hash: '#/overview', act: (page) => press(page, 'Walk through') },
  inspector: { hash: '#/inspect/P-401' },
  exploded: { hash: '#/inspect/P-401', act: (page) => page.getByLabel('Take apart').fill('1') },
  hydraulic: { hash: '#/inspect/HPU-301' },
  cooler: { hash: '#/inspect/CT-401' },
  robot: { hash: '#/inspect/R-201' },
  telemetry: { hash: '#/telemetry', settle: 2500 },
  lab: {
    hash: '#/lab', settle: 1500,
    act: async (page) => {
      await press(page, 'Run experiment');
      await page.locator('.lab-results').waitFor({ timeout: 90000 });
    },
  },
};

await mkdir(directory, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
page.on('console', (message) => {
  if (['error', 'warning'].includes(message.type())) console.log(`[${message.type()}]`, message.text().slice(0, 300));
});
page.on('pageerror', (error) => console.log('[pageerror]', error.message));

for (const [name, shot] of Object.entries(SHOTS)) {
  if (only.length && !only.includes(name)) continue;
  await page.goto(`${base}/`);
  await page.goto(`${base}/${shot.hash}`);
  await page.locator('main').waitFor();
  if (!['telemetry', 'lab'].includes(name)) await page.locator('canvas').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  await shot.act?.(page);
  await page.waitForTimeout(shot.settle ?? Number(process.env.SETTLE ?? 6000));
  await page.screenshot({ path: `${directory}/${name}.png`, timeout: 120000 });
  console.log(name);
}
await browser.close();
