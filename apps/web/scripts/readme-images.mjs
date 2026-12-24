// Regenerates the pictures in docs/images from the running application.
//   forge serve
//   node scripts/readme-images.mjs
import { chromium } from '@playwright/test';

const base = process.env.FORGE_URL ?? 'http://127.0.0.1:8000';
const out = '../../docs/images';
const post = async (path, body) => {
  const response = await fetch(`${base}/api/live/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
};

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
const open = async (hash, settle = 7000) => {
  await page.goto(`${base}/`);
  await page.goto(`${base}/${hash}`);
  await page.waitForTimeout(settle);
};
const shot = (name) => page.screenshot({ path: `${out}/${name}.png`, timeout: 120000 });
const press = (name) => page.getByRole('button', { name, exact: true }).click();

await post('reset', { name: 'Pump motor overheats' });
await post('speed', { speed: 1 });
await open('#/inspect/P-401', 2000);
await page.getByLabel('Take apart').fill('1');
await page.waitForTimeout(6000);
await shot('inspector');

await open('#/overview');
await press('Temperature');
await page.waitForTimeout(3000);
await shot('temperature');

// One fault, eighty minutes.
await post('actions', { type: 'fault', kind: 'motor_cooling_blocked', target: 'M-401', severity: 1, ramp: 60 });
for (let i = 0; i < 8; i += 1) await post('step', { seconds: 600 });
await page.waitForTimeout(1500);
await open('#/overview');
await shot('overview');

await open('#/telemetry', 2000);
await press('Whole session');
await page.waitForTimeout(3000);
await shot('telemetry');

await open('#/energy', 2500);
await press('5 min');
await page.waitForTimeout(1500);
await shot('energy');

await open('#/lab', 1500);
await press('Run experiment');
await page.locator('.lab-results').waitFor({ timeout: 90000 });
await page.waitForTimeout(1500);
await shot('lab');
await browser.close();
