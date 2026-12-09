/**
 * Headless live-site smoke against GitHub Pages.
 * Usage: node scripts/live-smoke.mjs [url]
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.argv[2] || 'https://aditano.github.io/spider-man-nyc/';
const outDir = 'test-artifacts/live';
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

await page.goto(url, { waitUntil: 'networkidle', timeout: 120_000 });
await page.waitForFunction(() => window.__GAME_API__, null, { timeout: 60_000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${outDir}/title-screen.png`, fullPage: true });

await page.evaluate(() => window.__GAME_API__.start());
await page.waitForFunction(() => window.__GAME_API__.getState().running);

const moved = await page.evaluate(() => {
  const api = window.__GAME_API__;
  api.setPosition(10, 2, 20);
  const before = api.getState().position.slice();
  api.move(0, -8);
  api.step(45);
  const after = api.getState().position.slice();
  return Math.hypot(after[0] - before[0], after[2] - before[2]);
});

const swung = await page.evaluate(() => {
  const api = window.__GAME_API__;
  api.setPosition(30, 55, 40);
  const ok = api.trySwing();
  api.holdSwing?.(true);
  api.step(25);
  const end = api.getState();
  return { ok, swinging: end.swinging, state: end.state, pos: end.position };
});

await page.waitForTimeout(1500);
const fps = await page.evaluate(() => window.__GAME_API__.getFps());
await page.screenshot({ path: `${outDir}/gameplay-swinging.png`, fullPage: true });

const result = {
  url,
  moved,
  swung,
  fps,
  consoleErrors: errors.filter((e) => !/favicon/i.test(e)),
};
fs.writeFileSync(`${outDir}/result.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));

await browser.close();
if (!swung.ok || !swung.swinging || moved < 1 || result.consoleErrors.length) {
  process.exit(1);
}
