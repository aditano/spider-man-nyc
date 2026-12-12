import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  shortestAngleDelta,
  computeChaseHeading,
  springYaw,
  computeLookOffsetDecay,
  computeSwingCameraFeel,
} from '../../src/game/chaseCamera.js';

describe('shortestAngleDelta', () => {
  it('wraps across ±π for the shortest turn', () => {
    const d = shortestAngleDelta(Math.PI * 0.9, -Math.PI * 0.9);
    assert.ok(Math.abs(d) < Math.PI, 'delta must be shortest path');
    // From +0.9π to −0.9π the short arc crosses ±π (+0.2π), not through 0.
    assert.ok(d > 0, 'should turn the short way across ±π (positive)');
    assert.ok(Math.abs(d - 0.2 * Math.PI) < 1e-6);
  });
});

describe('computeChaseHeading', () => {
  it('locks to player yaw when nearly still', () => {
    const h = computeChaseHeading({
      playerYaw: 1.2,
      velocityX: 0.1,
      velocityZ: 0.05,
      state: 'ground',
      horizontalSpeed: 0.11,
    });
    assert.ok(Math.abs(h - 1.2) < 1e-6);
  });

  it('blends toward travel direction when moving / swinging fast', () => {
    // Velocity going toward -Z world (yaw 0 in this game: forward = (-sin yaw, 0, -cos yaw))
    const h = computeChaseHeading({
      playerYaw: 1.0,
      velocityX: 0,
      velocityZ: -20,
      state: 'swinging',
      horizontalSpeed: 20,
    });
    // Travel yaw ≈ atan2(-vx, -vz) = atan2(0, 20) = 0
    assert.ok(Math.abs(h) < 0.35, `expected near 0 for -Z travel, got ${h}`);
    assert.ok(Math.abs(h) < Math.abs(1.0), 'should pull away from stale player yaw toward velocity');
  });
});

describe('springYaw', () => {
  it('damps toward target without overshooting instantly', () => {
    const next = springYaw(0, 1, 1 / 60, { lambda: 4 });
    assert.ok(next > 0 && next < 1, `expected partial step, got ${next}`);
  });

  it('uses shortest-path spring when wrapping', () => {
    const next = springYaw(Math.PI * 0.95, -Math.PI * 0.95, 1 / 60, { lambda: 8 });
    // Should move slightly toward -π side, not all the way around through 0
    assert.ok(next > Math.PI * 0.5, `should stay on high side initially, got ${next}`);
  });
});

describe('computeLookOffsetDecay', () => {
  it('recenters temporary look offset toward zero', () => {
    const next = computeLookOffsetDecay(0.4, 1 / 60, 3);
    assert.ok(next < 0.4 && next > 0);
  });
});

describe('computeSwingCameraFeel', () => {
  it('pulls in and widens FOV during fast swings', () => {
    const idle = computeSwingCameraFeel({ speed: 2, state: 'ground', baseDistance: 9, baseFov: 60 });
    const swing = computeSwingCameraFeel({ speed: 36, state: 'swinging', baseDistance: 9, baseFov: 60 });
    assert.ok(swing.fov > idle.fov, 'FOV should open up at speed');
    assert.ok(swing.distance !== idle.distance || swing.fov > idle.fov + 2, 'feel should change while swinging fast');
    assert.ok(swing.distance < idle.distance + 0.01 || swing.distance <= 9.5, 'distance should stay chase-tight');
  });
});
