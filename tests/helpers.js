import { expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

export const ARTIFACTS = path.resolve('test-artifacts');

export function ensureArtifacts() {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
}

export function attachConsoleTraps(page) {
  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  return consoleErrors;
}

export function filterSeriousErrors(consoleErrors) {
  return consoleErrors.filter(
    (e) =>
      !/favicon/i.test(e) &&
      !/Download the React DevTools/i.test(e) &&
      !/Failed to load resource/i.test(e) &&
      !/AbortError/i.test(e) &&
      !/setPointerCapture/i.test(e),
  );
}

export async function waitForGame(page, { running = false } = {}) {
  await page.waitForFunction(
    (needRunning) => {
      const api = window.__GAME_API__;
      if (!api) return false;
      return needRunning ? api.getState().running : true;
    },
    running,
    { timeout: 60_000 },
  );
}

export async function assertMoveAndSwing(page, { viaTouch = false, label = 'desktop' } = {}) {
  const before = await page.evaluate((touch) => {
    const api = window.__GAME_API__;
    api.setPosition(10, 2, 20);
    if (touch) {
      api.setTouchAxis(0, -1);
    } else {
      api.move(0, -8);
    }
    return api.getState().position.slice();
  }, viaTouch);

  await page.evaluate(() => window.__GAME_API__.step(45));
  const afterMove = await page.evaluate(() => {
    const api = window.__GAME_API__;
    api.setTouchAxis?.(0, 0);
    return api.getState().position.slice();
  });
  const moved = Math.hypot(afterMove[0] - before[0], afterMove[2] - before[2]);
  expect(moved, `${label} move distance`).toBeGreaterThan(1);

  const swung = await page.evaluate((touch) => {
    const api = window.__GAME_API__;
    api.setPosition(24, 28, 24);
    if (touch) {
      api.setTouchSwing(true);
      api.holdSwing(true);
    }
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
      fps: end.fps,
      quality: end.quality,
      isTouch: end.isTouch,
    };
  }, viaTouch);

  expect(swung.ok, `${label} swing attach`).toBeTruthy();
  expect(swung.swingingStart, `${label} swinging`).toBeTruthy();
  const swingDist = Math.hypot(
    swung.endPos[0] - swung.startPos[0],
    swung.endPos[1] - swung.startPos[1],
    swung.endPos[2] - swung.startPos[2],
  );
  expect(swingDist, `${label} swing travel`).toBeGreaterThan(2);
  return { moved, swung };
}

export async function sampleFps(page) {
  await page.evaluate(() => {
    const api = window.__GAME_API__;
    api.setPosition(20, 40, 20);
    api.trySwing();
    api.holdSwing(true);
    // Ensure the game loop is considered visible under automation
    const g = window.__GAME__;
    if (g) {
      g.paused = false;
      g._last = performance.now();
    }
  });
  await page.waitForTimeout(2500);
  const fps = await page.evaluate(() => window.__GAME_API__.getFps());
  if (fps > 0) return fps;
  // Fallback measure: count rAFs for ~1s (webkit headless can delay first sample)
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        let n = 0;
        const start = performance.now();
        const tick = (t) => {
          n++;
          if (t - start < 1000) requestAnimationFrame(tick);
          else resolve(n);
        };
        requestAnimationFrame(tick);
      }),
  );
}
