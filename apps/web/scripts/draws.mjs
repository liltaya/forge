// Counts draw calls and triangles per frame in the running application.
//   node scripts/draws.mjs
import { chromium } from '@playwright/test';

const base = process.env.FORGE_URL ?? 'http://127.0.0.1:8000';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => {
  const counts = { calls: 0, triangles: 0, frames: 0 };
  window.__draws = counts;
  const proto = WebGL2RenderingContext.prototype;
  const wrap = (name, vertices) => {
    const original = proto[name];
    proto[name] = function counted(...args) {
      counts.calls += 1;
      if (args[0] === this.TRIANGLES) counts.triangles += vertices(args) / 3;
      return original.apply(this, args);
    };
  };
  wrap('drawArrays', (a) => a[2]);
  wrap('drawElements', (a) => a[1]);
  wrap('drawArraysInstanced', (a) => a[2] * a[3]);
  wrap('drawElementsInstanced', (a) => a[1] * a[4]);
  const tick = () => { counts.frames += 1; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
for (const detail of ['high', 'low']) {
  await page.addInitScript((value) => localStorage.setItem('forge.quality', value), detail);
  await page.goto(`${base}/#/overview`);
  await page.reload();
  await page.locator('canvas').waitFor();
  await page.waitForTimeout(8000);
  const per = await page.evaluate(async () => {
    const start = { ...window.__draws };
    await new Promise((done) => { setTimeout(done, 5000); });
    const end = window.__draws;
    const frames = end.frames - start.frames;
    return {
      calls: Math.round((end.calls - start.calls) / frames),
      triangles: Math.round((end.triangles - start.triangles) / frames),
    };
  });
  console.log(`${detail} detail: ${per.calls} draw calls and ${per.triangles} triangles per frame, shadow pass included`);
}
await browser.close();
