/**
 * Spider-Man 2 (PS2) style chase-camera helpers:
 * forward-locked heading, spring damping, temporary look offset, swing feel.
 */

import { clamp, damp } from './math.js';

/** Shortest signed delta from `from` to `to` in radians (−π, π]. */
export function shortestAngleDelta(from, to) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Heading the chase cam should lock behind.
 * Prefer travel/velocity when moving; otherwise character yaw.
 */
export function computeChaseHeading({
  playerYaw = 0,
  velocityX = 0,
  velocityZ = 0,
  state = 'ground',
  horizontalSpeed = 0,
} = {}) {
  const stillThreshold = state === 'swinging' || state === 'diving' ? 1.2 : 2.4;
  if (horizontalSpeed < stillThreshold) return playerYaw;

  // Match Player.forward convention: yaw = atan2(-x, -z)
  const travelYaw = Math.atan2(-velocityX, -velocityZ);
  const blend =
    state === 'swinging' || state === 'diving'
      ? clamp(horizontalSpeed / 18, 0.55, 0.92)
      : clamp(horizontalSpeed / 14, 0.35, 0.85);

  return playerYaw + shortestAngleDelta(playerYaw, travelYaw) * blend;
}

/** Critically-damped-ish yaw spring using shortest path. */
export function springYaw(current, target, dt, { lambda = 4 } = {}) {
  const delta = shortestAngleDelta(current, target);
  return current + delta * (1 - Math.exp(-lambda * Math.max(0, dt)));
}

/** Gently recenter temporary look offset after manual look. */
export function computeLookOffsetDecay(offset, dt, settle = 2.2) {
  return damp(offset, 0, settle, Math.max(0, dt));
}

/**
 * Dynamic distance / FOV for swing & dive speed feel.
 */
export function computeSwingCameraFeel({
  speed = 0,
  state = 'ground',
  baseDistance = 9,
  baseFov = 60,
} = {}) {
  const fast = clamp(speed - 12, 0, 40);
  let fov = baseFov + fast * 0.55;
  let distance = baseDistance;

  if (state === 'diving') {
    fov += 12;
    distance -= 1.5;
  } else if (state === 'swinging') {
    fov += clamp(speed - 16, 0, 28) * 0.25;
    // Pull slightly closer at high swing speed for over-the-shoulder drama
    distance -= clamp(speed - 14, 0, 30) * 0.04;
  }

  return {
    fov: clamp(fov, baseFov, 92),
    distance: clamp(distance, 6.5, baseDistance + 1.5),
  };
}
