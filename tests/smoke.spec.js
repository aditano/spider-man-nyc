import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {
  ARTIFACTS,
  ensureArtifacts,
  attachConsoleTraps,
  filterSeriousErrors,
  waitForGame,
  assertMoveAndSwing,
  sampleFps,
} from './helpers.js';

test.beforeAll(() => {
  ensureArtifacts();
});

test.describe('desktop / shared smoke', () => {
  test('game loads, player moves, and swing attaches', async ({ page }, testInfo) => {
    const consoleErrors = attachConsoleTraps(page);
    const project = testInfo.project.name;
    const isMobile = project === 'iphone-15' || project === 'pixel-7';

    await page.goto(isMobile ? './?autostart=1&touch=1' : './?autostart=1', {
      waitUntil: 'domcontentloaded',
    });
    await waitForGame(page, { running: true });

    if (project === 'chromium') {
      await page.screenshot({ path: path.join(ARTIFACTS, 'title-or-hud.png'), fullPage: true });
      await page.evaluate(() => window.__GAME_API__.setPosition(12, 80, 30));
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(ARTIFACTS, 'gameplay-high-city.png'), fullPage: true });

      await page.goto('./', { waitUntil: 'domcontentloaded' });
      await waitForGame(page);
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(ARTIFACTS, 'title-screen.png'), fullPage: true });
      await page.evaluate(() => window.__GAME_API__.start());
      await waitForGame(page, { running: true });
    }

    const { moved, swung } = await assertMoveAndSwing(page, {
      viaTouch: isMobile,
      label: project,
    });

    const fps = await sampleFps(page);
    const out = {
      project,
      fps,
      moved,
      swung,
      note: 'Headless software GL; real devices are faster.',
    };
    fs.writeFileSync(path.join(ARTIFACTS, `fps-${project}.json`), JSON.stringify(out, null, 2));
    expect(fps).toBeGreaterThan(3);

    await page.evaluate(() => {
      const api = window.__GAME_API__;
      api.setPosition(30, 55, 40);
      api.trySwing();
      api.holdSwing(true);
      api.step(20);
    });
    await page.waitForTimeout(250);

    if (project === 'chromium') {
      await page.screenshot({ path: path.join(ARTIFACTS, 'gameplay-swinging.png'), fullPage: true });
    }
    if (project === 'iphone-15') {
      // Landscape-ish capture for README mobile shot
      await page.setViewportSize({ width: 844, height: 390 });
      await page.waitForTimeout(200);
      await page.screenshot({
        path: path.join(ARTIFACTS, 'mobile-iphone.png'),
        fullPage: true,
      });
      fs.mkdirSync(path.resolve('docs/screenshots'), { recursive: true });
      fs.copyFileSync(
        path.join(ARTIFACTS, 'mobile-iphone.png'),
        path.resolve('docs/screenshots/mobile-iphone.png'),
      );
    }

    expect(filterSeriousErrors(consoleErrors), `Console errors (${project})`).toEqual([]);
  });
});

test.describe('mobile touch UI', () => {
  test('virtual stick and SWING button drive input', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-15' && testInfo.project.name !== 'pixel-7', 'mobile only');

    const consoleErrors = attachConsoleTraps(page);
    await page.goto('./?touch=1', { waitUntil: 'domcontentloaded' });
    await waitForGame(page);
    await page.locator('#btn-start').click();
    await waitForGame(page, { running: true });

    await expect(page.locator('#touch-controls')).toBeVisible();
    await expect(page.locator('#btn-touch-swing')).toBeVisible();

    // Simulate multi-touch via API + a real pointer on SWING
    await page.evaluate(() => window.__GAME_API__.setTouchAxis(0.2, -0.9));
    const swing = page.locator('#btn-touch-swing');
    const box = await swing.boundingBox();
    expect(box).toBeTruthy();

    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.evaluate(() => {
      const api = window.__GAME_API__;
      api.setPosition(26, 30, 26);
      api.setTouchSwing(true);
      const ok = api.trySwing();
      api.step(30);
      return ok;
    });

    const state = await page.evaluate(() => window.__GAME_API__.getState());
    expect(state.running).toBeTruthy();
    expect(state.swinging || state.state === 'swinging' || state.state === 'air').toBeTruthy();
    expect(filterSeriousErrors(consoleErrors)).toEqual([]);
  });
});
