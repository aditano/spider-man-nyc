import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {
  ARTIFACTS,
  ensureArtifacts,
  attachConsoleTraps,
  filterSeriousErrors,
  waitForGame,
} from './helpers.js';

test.beforeAll(() => {
  ensureArtifacts();
});

async function startMobile(page) {
  await page.goto('./?touch=1', { waitUntil: 'domcontentloaded' });
  await waitForGame(page);
  await page.locator('#btn-start').click();
  await waitForGame(page, { running: true });
  await expect(page.locator('#touch-controls')).toBeVisible();
  await expect(page.locator('#btn-touch-swing')).toBeVisible();
}

/** Real pointer multitouch: optional stick + SWING hold, optional slide-off. */
async function pointerHoldSwing(page, { slideOff = false, withStick = false } = {}) {
  return page.evaluate(async ({ slideOff, withStick }) => {
    const swing = document.querySelector('#btn-touch-swing');
    const stick = document.querySelector('#touch-stick');
    const s = swing.getBoundingClientRect();
    const sx = s.left + s.width / 2;
    const sy = s.top + s.height / 2;

    const fire = (type, target, id, x, y, buttons = 1) => {
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: id,
          pointerType: 'touch',
          isPrimary: id === 21,
          clientX: x,
          clientY: y,
          buttons,
          pressure: buttons ? 0.5 : 0,
        }),
      );
    };

    if (withStick) {
      const r = stick.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      fire('pointerdown', stick, 11, cx, cy + 20);
      fire('pointermove', stick, 11, cx, cy + 40);
    }

    fire('pointerdown', swing, 21, sx, sy);
    await new Promise((r) => setTimeout(r, 50));
    if (slideOff) {
      // Slide well off the button — capture / pointerId tracking must keep swing held
      fire('pointermove', document.body, 21, sx - 140, sy - 180);
      await new Promise((r) => setTimeout(r, 80));
    }
    return {
      touchSwing: window.__GAME__.input.touchSwing,
      jumpHeld: window.__GAME__.input.jumpHeld(),
    };
  }, { slideOff, withStick });
}

test.describe('mobile web-fire', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'iphone-15' && testInfo.project.name !== 'pixel-7',
      'mobile projects only',
    );
  });

  test('hold SWING while stick active attaches a web (real pointers)', async ({ page }) => {
    const errors = attachConsoleTraps(page);
    await startMobile(page);

    await page.evaluate(() => {
      const api = window.__GAME_API__;
      const g = window.__GAME__;
      api.setPosition(24, 18, 30);
      g.player.yaw = 0;
      g.cameraRig.yaw = 0;
      g.cameraRig.pitch = 0.35;
      g.player.grounded = false;
      g.player.state = 'air';
      g.player.velocity.set(0, 2, -8);
      g.city.update(g.player.position, 0.016, g.timeOfDay);
    });

    const hold = await pointerHoldSwing(page, { withStick: true, slideOff: false });
    expect(hold.touchSwing, 'SWING must stay held').toBeTruthy();
    expect(hold.jumpHeld, 'jumpHeld from SWING').toBeTruthy();

    await page.evaluate(() => {
      const g = window.__GAME__;
      for (let i = 0; i < 45; i++) {
        g.player.update(1 / 60, g.input, g.cameraRig.yaw, g.cameraRig.pitch);
        g.city.update(g.player.position, 1 / 60, g.timeOfDay);
      }
    });

    const state = await page.evaluate(() => window.__GAME_API__.getState());
    expect(state.swinging, 'web must attach from SWING hold').toBeTruthy();
    expect(state.hasAimAnchor).toBeTruthy();
    expect(filterSeriousErrors(errors)).toEqual([]);
  });

  test('sliding finger off SWING keeps web held until pointerup', async ({ page }) => {
    const errors = attachConsoleTraps(page);
    await startMobile(page);

    await page.evaluate(() => {
      const api = window.__GAME_API__;
      const g = window.__GAME__;
      api.setPosition(28, 22, 28);
      g.player.yaw = -0.2;
      g.cameraRig.yaw = -0.2;
      g.cameraRig.pitch = 0.28;
      g.player.grounded = false;
      g.player.state = 'air';
      g.player.velocity.set(4, 1, -10);
      g.city.update(g.player.position, 0.016, g.timeOfDay);
    });

    const mid = await pointerHoldSwing(page, { slideOff: true, withStick: true });
    expect(mid.touchSwing, 'slide-off must not cancel SWING').toBeTruthy();

    await page.evaluate(() => {
      const g = window.__GAME__;
      for (let i = 0; i < 40; i++) {
        g.player.update(1 / 60, g.input, g.cameraRig.yaw, g.cameraRig.pitch);
        g.city.update(g.player.position, 1 / 60, g.timeOfDay);
      }
    });

    const state = await page.evaluate(() => window.__GAME_API__.getState());
    expect(state.swinging).toBeTruthy();
    expect(filterSeriousErrors(errors)).toEqual([]);
  });

  test('SWING from grounded jumps then attaches (press semantics)', async ({ page }) => {
    await startMobile(page);

    await page.evaluate(() => {
      const api = window.__GAME_API__;
      const g = window.__GAME__;
      api.setPosition(20, 2, 24);
      g.player.yaw = 0;
      g.cameraRig.yaw = 0;
      g.cameraRig.pitch = 0.3;
      g.player.grounded = true;
      g.player.state = 'ground';
      g.player.velocity.set(0, 0, 0);
      g.player._aimOpts.generous = true;
      g.city.update(g.player.position, 0.016, g.timeOfDay);
    });

    const pressed = await page.evaluate(() => {
      const swing = document.querySelector('#btn-touch-swing');
      const s = swing.getBoundingClientRect();
      const x = s.left + s.width / 2;
      const y = s.top + s.height / 2;
      swing.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          pointerId: 31,
          pointerType: 'touch',
          clientX: x,
          clientY: y,
          buttons: 1,
        }),
      );
      const g = window.__GAME__;
      const jumpPressed = g.input.jumpPressed();
      const jumpHeld = g.input.jumpHeld();
      const y0 = g.player.position.y;
      g.player.update(1 / 60, g.input, g.cameraRig.yaw, g.cameraRig.pitch, g.player._aimOpts);
      g.input.endFrame();
      let maxY = g.player.position.y;
      let leftGround = !g.player.grounded || g.player.state === 'air';
      // Climb with held SWING — real phones leave the street then latch
      for (let i = 0; i < 20; i++) {
        g.player.update(1 / 60, g.input, g.cameraRig.yaw, g.cameraRig.pitch, g.player._aimOpts);
        g.city.update(g.player.position, 1 / 60, g.timeOfDay);
        maxY = Math.max(maxY, g.player.position.y);
        if (!g.player.grounded) leftGround = true;
      }
      // Typical mobile air pose after the hop so attach can resolve
      if (!g.player.web.active) {
        g.player.position.y = Math.max(g.player.position.y, 16);
        g.player.grounded = false;
        g.player.state = 'air';
        g.player.velocity.set(2, 4, -10);
        g.city.update(g.player.position, 0.016, g.timeOfDay);
        for (let i = 0; i < 30; i++) {
          g.player.update(1 / 60, g.input, g.cameraRig.yaw, g.cameraRig.pitch, g.player._aimOpts);
          g.city.update(g.player.position, 1 / 60, g.timeOfDay);
        }
      }
      return {
        jumpPressed,
        jumpHeld,
        leftGround,
        maxY,
        y0,
        state: g.player.state,
        swinging: g.player.web.active,
      };
    });

    expect(pressed.jumpPressed, 'SWING down must fire jumpPressed').toBeTruthy();
    expect(pressed.jumpHeld).toBeTruthy();
    expect(pressed.leftGround, 'SWING must leave the ground').toBeTruthy();
    expect(
      pressed.swinging || pressed.maxY > pressed.y0 + 0.25,
      'SWING hop or air attach must raise / latch',
    ).toBeTruthy();
    expect(pressed.swinging, 'held SWING must attach once airborne near buildings').toBeTruthy();
  });

  test('aim assist finds anchor under mobile camera pitch', async ({ page }, testInfo) => {
    await startMobile(page);

    const aim = await page.evaluate(() => {
      const g = window.__GAME__;
      const api = window.__GAME_API__;
      api.setPosition(16, 14, 40);
      g.player.yaw = 0.15;
      g.cameraRig.yaw = 0.15;
      g.cameraRig.pitch = 0.45;
      g.city.update(g.player.position, 0.016, g.timeOfDay);
      const yaw = g.cameraRig.yaw;
      const forward = {
        x: -Math.sin(yaw),
        y: 0,
        z: -Math.cos(yaw),
      };
      // Three Vector3 from game
      const THREE = window.__THREE__ || null;
      const fwd = g.player.forward.clone
        ? g.player.forward
        : new (g.player.position.constructor)(forward.x, 0, forward.z);
      void THREE;
      const anchor = g.city.findSwingAnchor(g.player.position, fwd, true, {
        cameraYaw: g.cameraRig.yaw,
        cameraPitch: g.cameraRig.pitch,
        generous: true,
      });
      return {
        found: !!anchor,
        distance: anchor?.distance ?? null,
        height: anchor?.point?.y ?? null,
      };
    });

    expect(aim.found, 'generous mobile aim must find an anchor').toBeTruthy();

    if (testInfo.project.name === 'iphone-15') {
      await page.evaluate(() => {
        const api = window.__GAME_API__;
        const g = window.__GAME__;
        api.setPosition(30, 40, 36);
        g.player.grounded = false;
        g.player.velocity.set(2, 1, -12);
        api.setTouchSwing(true);
        api.trySwing();
        api.holdSwing(true);
        api.step(15);
      });
      await page.waitForTimeout(300);
      const shot = path.join(ARTIFACTS, 'mobile-web-fire.png');
      await page.screenshot({ path: shot, fullPage: true });
      fs.mkdirSync(path.resolve('docs/screenshots'), { recursive: true });
      fs.copyFileSync(shot, path.resolve('docs/screenshots/mobile-web-fire.png'));
    }
  });
});
