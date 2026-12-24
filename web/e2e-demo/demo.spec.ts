import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const seconds = async (page: Page) =>
  (await page.locator('.topbar-clock').innerText()).split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

const MACHINES = ['CV-101', 'R-201', 'R-202', 'PR-301', 'HPU-301', 'P-401', 'CT-401', 'T-401'];

test('a fault spreads without any server', async ({ page }) => {
  const errors: string[] = [];
  const outside: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (!/^(http:\/\/127\.0\.0\.1:8138|data:|blob:)/.test(request.url())) outside.push(request.url());
  });
  await page.goto('/');
  await page.getByLabel('Equipment').getByRole('button', { name: /^P-401/ }).click();
  await page.getByRole('combobox', { name: 'Fault', exact: true }).selectOption('rotor_unbalance');
  await page.getByRole('button', { name: 'Inject fault' }).click();
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('60');
  const events = page.getByRole('region', { name: 'Events' }).getByRole('list');
  await expect(events).toContainText('vibration velocity', { timeout: 30_000 });

  await page.getByRole('button', { name: 'Pause' }).click();
  const before = await seconds(page);
  await page.getByTitle('Advance one simulated second').click();
  await expect.poll(() => seconds(page)).toBe(before + 1);

  await page.getByRole('button', { name: 'New session' }).click();
  await expect(page.getByText('Session 2')).toBeVisible();
  expect(await seconds(page)).toBeLessThan(5);
  expect(errors).toEqual([]);
  expect(outside).toEqual([]);
});

test('every machine opens in the inspector', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const id of MACHINES) {
    await page.goto(`/#/inspect/${id}`);
    await expect(page.locator('.inspector-title h1')).toContainText(id);
    await expect(page.locator('.inspector-stage canvas')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('telemetry comes from memory, and other screens are not offered', async ({ page }) => {
  await page.goto('/#/telemetry');
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('60');
  await expect.poll(() => seconds(page), { timeout: 30_000 }).toBeGreaterThan(120);
  await page.getByRole('button', { name: 'Whole session' }).click();
  await expect(page.locator('.plot-legend b').first()).toHaveText(/^\d/);
  await expect(page.getByRole('navigation', { name: 'Screens' }).getByRole('link')).toHaveText(
    ['Overview', 'Inspector', 'Telemetry'],
  );
  await expect(page.getByText('Export this session')).toHaveCount(0);

  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map((violation) => violation.id)).toEqual([]);
});
