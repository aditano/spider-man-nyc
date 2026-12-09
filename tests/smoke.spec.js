import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const ARTIFACTS = path.resolve('test-artifacts');

test.beforeAll(() => {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
});

test('game loads, player moves, and swing attaches', async ({ page }) => {
  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto('./?autostart=1', { waitUntil: 'networkidle' });

  // Wait for game API
  await page.waitForFunction(() => window.__GAME_API__ && window.__GAME_API__.getState().running, null, {
    timeout: 60_000,
  });

  await page.screenshot({ path: path.join(ARTIFACTS, 'title-or-hud.png'), fullPage: true });

  // Capture a title-screen style shot by briefly showing start overlay isn't needed;
  // take gameplay city overview after positioning high
  await page.evaluate(() => {
    const api = window.__GAME_API__;
    api.setPosition(12, 80, 30);
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(ARTIFACTS, 'gameplay-high-city.png'), fullPage: true });

  // Reload for a clean title screenshot
  await page.goto('./', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__GAME_API__, null, { timeout: 60_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(ARTIFACTS, 'title-screen.png'), fullPage: true });

  // Start and verify movement
  await page.evaluate(() => window.__GAME_API__.start());
  await page.waitForFunction(() => window.__GAME_API__.getState().running);

  const before = await page.evaluate(() => {
    const api = window.__GAME_API__;
    api.setPosition(10, 2, 20);
    api.move(0, -8);
    return api.getState().position.slice();
  });

  await page.evaluate(() => window.__GAME_API__.step(45));
  const afterMove = await page.evaluate(() => window.__GAME_API__.getState().position.slice());
  const moved = Math.hypot(afterMove[0] - before[0], afterMove[2] - before[2]);
  expect(moved).toBeGreaterThan(1);

  // Swing attach + movement along arc
  const swung = await page.evaluate(() => {
    const api = window.__GAME_API__;
    api.setPosition(24, 28, 24);
    const ok = api.trySwing();
    if (!ok) return { ok: false };
    const start = api.getState();
    api.step(40);
    const end = api.getState();
    return {
      ok: true,
      swingingStart: start.swinging,
      swingingEnd: end.swinging || start.swinging,
      startPos: start.position,
      endPos: end.position,
      state: end.state,
    };
  });

  expect(swung.ok).toBeTruthy();
  expect(swung.swingingStart).toBeTruthy();
  const swingDist = Math.hypot(
    swung.endPos[0] - swung.startPos[0],
    swung.endPos[1] - swung.startPos[1],
    swung.endPos[2] - swung.startPos[2],
  );
  expect(swingDist).toBeGreaterThan(2);

  // Measure FPS over ~2s of rendering
  await page.evaluate(() => {
    window.__GAME_API__.setPosition(20, 40, 20);
    window.__GAME_API__.trySwing();
  });
  await page.waitForTimeout(2200);
  const fps = await page.evaluate(() => window.__GAME_API__.getFps());
  fs.writeFileSync(
    path.join(ARTIFACTS, 'fps.json'),
    JSON.stringify(
      {
        fps,
        note: 'Measured in headless Chromium with software GL; real M2 hardware will be faster.',
        swung,
        moved,
      },
      null,
      2,
    ),
  );

  expect(fps).toBeGreaterThan(5);

  // Dramatic high swing screenshot with web held
  await page.evaluate(() => {
    const api = window.__GAME_API__;
    api.setPosition(30, 55, 40);
    api.trySwing();
    api.holdSwing(true);
    api.step(20);
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(ARTIFACTS, 'gameplay-swinging.png'), fullPage: true });

  const serious = consoleErrors.filter(
    (e) =>
      !/favicon/i.test(e) &&
      !/Download the React DevTools/i.test(e) &&
      !/Failed to load resource/i.test(e),
  );
  expect(serious, `Console errors: ${serious.join('\n')}`).toEqual([]);
});
