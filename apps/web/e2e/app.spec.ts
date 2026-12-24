import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page, WebSocketRoute } from '@playwright/test';

const live = (request: APIRequestContext, path: string, data: object) =>
  request.post(`/api/live/${path}`, { data });

test.beforeEach(async ({ request }) => {
  await live(request, 'reset', { name: 'test' });
  await live(request, 'speed', { speed: 1 });
});

async function openPaused(page: Page, request: APIRequestContext, hash: string) {
  await live(request, 'run', { running: false });
  await page.goto(`/${hash}`);
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeEnabled();
}

test('numbers on screen are the numbers from the engine', async ({ page, request }) => {
  await openPaused(page, request, '#/inspect/P-401');
  const registry = await (await request.get('/api/registry')).json();
  const frame = await (await request.get('/api/live')).json();
  const index = registry.signals.findIndex((s: { id: string }) => s.id === 'P-401.flow');
  const row = page.locator('.readings li', { hasText: 'Coolant flow' });
  await expect(row.locator('.readings-value')).toHaveText(frame.values[index].toFixed(1));
});

test('a fault injected on screen raises an alarm on screen', async ({ page, request }) => {
  await openPaused(page, request, '#/overview');
  await page.getByLabel('Equipment').getByRole('button', { name: /^P-401/ }).click();
  await page.getByRole('combobox', { name: 'Fault', exact: true }).selectOption('rotor_unbalance');
  await page.getByRole('button', { name: 'Inject fault' }).click();
  await expect(page.getByRole('button', { name: 'Clear', exact: true })).toBeVisible();

  await live(request, 'step', { seconds: 60 });
  const row = page.locator('.readings li', { hasText: 'Vibration velocity' });
  await expect(row).toHaveAttribute('data-level', /warning|alarm/);
  await expect(page.getByRole('region', { name: 'Events' }).getByRole('list')).toContainText('vibration velocity');

  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await live(request, 'step', { seconds: 60 });
  await expect(row).toHaveAttribute('data-level', 'normal');
});

test('a lost connection is shown and recovers by itself', async ({ page, request }) => {
  let refuse = false;
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket(/stream/, (route) => {
    if (refuse) { void route.close(); return; }
    route.connectToServer();
    socket = route;
  });
  await openPaused(page, request, '#/telemetry');
  refuse = true;
  await socket!.close();
  await expect(page.getByText('Connection lost, trying again')).toBeVisible();

  // Things happen while the page is cut off.
  await live(request, 'step', { seconds: 45 });
  refuse = false;
  await expect(page.locator('.topbar-clock')).toHaveText('0:45', { timeout: 20_000 });
});

test('telemetry export carries the chosen signals', async ({ page, request }) => {
  await openPaused(page, request, '#/telemetry');
  await live(request, 'step', { seconds: 30 });
  await page.waitForTimeout(1500);
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('link', { name: 'CSV' }).click(),
  ]);
  const stream = await download.createReadStream();
  let text = '';
  for await (const chunk of stream) text += chunk;
  expect(text.split('\n')[0]).toBe('t_s,PR-301.die_temp [°C],HPU-301.oil_temp [°C],P-401.flow [L/min]');
  expect(text.split('\n').length).toBeGreaterThan(25);
});

test('an experiment shows how the fault spread', async ({ page, request }) => {
  await openPaused(page, request, '#/lab');
  await page.getByLabel('Kind').selectOption('conveyor_obstruction');
  await page.getByLabel('Run for').fill('40');
  await page.getByRole('button', { name: 'Run experiment' }).click();
  const table = page.locator('.summary');
  await expect(table).toBeVisible({ timeout: 60_000 });
  const cells = await table.getByRole('row', { name: /Parts forged/ }).getByRole('cell').allInnerTexts();
  expect(Number(cells[1])).toBeLessThan(Number(cells[0]));
  await expect(page.locator('.spread-node[data-on="true"]', { hasText: 'CV-101' })).toBeVisible();
  // Moving the scrubber back to the start takes the spread away again.
  await page.getByLabel('Time after the fault').fill('0');
  await expect(page.locator('.spread-node[data-on="true"]')).toHaveCount(0);
});

test('changing screens leaves no errors behind', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openPaused(page, request, '#/overview');
  for (const hash of ['#/inspect/P-401', '#/inspect/PR-301', '#/telemetry', '#/energy', '#/overview', '#/lab']) {
    await page.waitForTimeout(1500);
    await page.evaluate((next) => { window.location.hash = next; }, hash);
  }
  await expect(page.getByRole('heading', { name: 'Experiment', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the energy screen shows what the meter counted', async ({ page, request }) => {
  await openPaused(page, request, '#/energy');
  await live(request, 'step', { seconds: 150 });
  const { session } = await (await request.get('/api/live')).json();
  const report = await (await request.get(`/api/sessions/${session}/energy?interval=60`)).json();

  await page.getByRole('button', { name: '1 min' }).click();
  const figure = (label: string) => page.locator('.figures div', { hasText: label }).locator('b');
  await expect(figure('Electrical energy')).toHaveText(report.energy_kwh.toFixed(2));
  await expect(figure('Peak demand')).toHaveText(report.peak_kw.toFixed(2));

  // Two full minutes and the half minute that is not finished.
  await page.getByText(/intervals as a table/).click();
  await expect(page.locator('.demand tbody tr')).toHaveCount(report.intervals.length);
  await expect(page.locator('.demand tbody tr').last()).toContainText('not full');

  // A price typed in is used at once.
  await page.getByRole('spinbutton', { name: /^Energy/ }).fill('0.5');
  await expect(figure('Energy cost')).toHaveText((report.energy_kwh * 0.5).toFixed(2));
});

for (const hash of ['#/overview', '#/inspect/P-401', '#/telemetry', '#/energy', '#/lab']) {
  test(`no accessibility violations on ${hash}`, async ({ page, request }) => {
    await openPaused(page, request, hash);
    await page.waitForTimeout(1000);
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
  });
}
