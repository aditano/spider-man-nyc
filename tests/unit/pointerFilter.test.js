import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  POINTER_FILTER_DEFAULTS,
  isMacLike,
  filterPointerDelta,
  createPointerFilter,
} from '../../src/game/pointerFilter.js';

describe('isMacLike', () => {
  it('detects Macintosh user agents and MacIntel platform', () => {
    assert.equal(isMacLike('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', 'MacIntel'), true);
    assert.equal(isMacLike('', 'MacIntel'), true);
    assert.equal(isMacLike('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32'), false);
  });
});

describe('filterPointerDelta', () => {
  it('rejects micro-jitter inside the dead zone', () => {
    const state = { fx: 0, fy: 0 };
    const out = filterPointerDelta(0.1, -0.1, state, { ...POINTER_FILTER_DEFAULTS, isMac: true });
    assert.equal(out.dx, 0);
    assert.equal(out.dy, 0);
  });

  it('clamps pathological pointer-lock / momentum spikes', () => {
    const state = { fx: 0, fy: 0 };
    const out = filterPointerDelta(400, -400, state, {
      ...POINTER_FILTER_DEFAULTS,
      isMac: true,
      smoothing: 1,
      deadZone: 0,
      postSmoothDeadZone: 0,
    });
    const maxAfterSens = POINTER_FILTER_DEFAULTS.maxDelta * POINTER_FILTER_DEFAULTS.macSensitivity + 0.01;
    assert.ok(Math.abs(out.dx) <= maxAfterSens, `dx ${out.dx} should be clamped`);
    assert.ok(Math.abs(out.dy) <= maxAfterSens, `dy ${out.dy} should be clamped`);
  });

  it('applies lower Mac sensitivity than default', () => {
    const macState = { fx: 0, fy: 0 };
    const winState = { fx: 0, fy: 0 };
    const opts = { ...POINTER_FILTER_DEFAULTS, smoothing: 1, deadZone: 0, postSmoothDeadZone: 0 };
    const mac = filterPointerDelta(10, 0, macState, { ...opts, isMac: true, pointerLocked: true });
    const win = filterPointerDelta(10, 0, winState, { ...opts, isMac: false, pointerLocked: true });
    assert.ok(Math.abs(mac.dx) < Math.abs(win.dx), 'Mac sensitivity should be lower');
  });

  it('low-pass filters successive samples toward the new value', () => {
    const state = { fx: 0, fy: 0 };
    const opts = {
      ...POINTER_FILTER_DEFAULTS,
      smoothing: 0.5,
      deadZone: 0,
      postSmoothDeadZone: 0,
      macSensitivity: 1,
      defaultSensitivity: 1,
      unlockedScale: 1,
      isMac: false,
      pointerLocked: true,
    };
    const a = filterPointerDelta(10, 0, state, opts);
    assert.ok(a.dx > 0 && a.dx < 10, `first sample should be partially smoothed, got ${a.dx}`);
    const b = filterPointerDelta(10, 0, state, opts);
    assert.ok(b.dx > a.dx, 'second identical sample should rise toward target');
  });

  it('uses unlockedScale when pointer lock is off', () => {
    const lockedState = { fx: 0, fy: 0 };
    const unlockedState = { fx: 0, fy: 0 };
    const base = {
      ...POINTER_FILTER_DEFAULTS,
      smoothing: 1,
      deadZone: 0,
      postSmoothDeadZone: 0,
      isMac: true,
    };
    const locked = filterPointerDelta(12, 0, lockedState, { ...base, pointerLocked: true });
    const unlocked = filterPointerDelta(12, 0, unlockedState, { ...base, pointerLocked: false });
    assert.ok(Math.abs(unlocked.dx) < Math.abs(locked.dx));
  });
});

describe('createPointerFilter', () => {
  it('reset clears smoothing state', () => {
    const filter = createPointerFilter({
      smoothing: 1,
      deadZone: 0,
      postSmoothDeadZone: 0,
      macSensitivity: 1,
      defaultSensitivity: 1,
      unlockedScale: 1,
      isMac: false,
    });
    filter.process(8, 4, { pointerLocked: true });
    filter.reset();
    const out = filter.process(0, 0, { pointerLocked: true });
    // After reset, zero input with dead zone / post-smooth should stay near zero
    assert.equal(out.dx, 0);
    assert.equal(out.dy, 0);
  });
});
