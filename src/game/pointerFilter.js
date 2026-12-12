/**
 * Mac trackpad–friendly pointer delta filtering.
 * Pure helpers + stateful filter for Input.js.
 */

export const POINTER_FILTER_DEFAULTS = Object.freeze({
  /** Reject micro-jitter below this magnitude (pixels). */
  deadZone: 0.45,
  /** Hard clamp for pointer-lock / momentum spikes (pixels per event). */
  maxDelta: 28,
  /** Exponential smoothing coefficient (higher = snappier). */
  smoothing: 0.42,
  /** Scale applied after filtering on macOS-like devices. */
  macSensitivity: 0.52,
  /** Scale for non-Mac mice / trackpads. */
  defaultSensitivity: 0.78,
  /** Extra scale when dragging without pointer lock (trackpad free-look). */
  unlockedScale: 0.88,
  /** Secondary dead zone after smoothing (rejects residual jitter). */
  postSmoothDeadZone: 0.08,
});

/**
 * @param {string} [ua]
 * @param {string} [platform]
 */
export function isMacLike(ua = '', platform = '') {
  const p = platform || '';
  const u = ua || '';
  return /Mac|iPhone|iPad|iPod/i.test(p) || /Macintosh|Mac OS X/i.test(u);
}

/**
 * Apply dead zone, spike clamp, platform sensitivity, and low-pass smoothing.
 * @param {number} rawDx
 * @param {number} rawDy
 * @param {{ fx: number, fy: number }} state mutable filter state
 * @param {Partial<typeof POINTER_FILTER_DEFAULTS> & { isMac?: boolean, pointerLocked?: boolean }} [opts]
 * @returns {{ dx: number, dy: number, fx: number, fy: number }}
 */
export function filterPointerDelta(rawDx, rawDy, state, opts = {}) {
  const cfg = { ...POINTER_FILTER_DEFAULTS, ...opts };
  const isMac = !!opts.isMac;
  const pointerLocked = opts.pointerLocked !== false;

  let dx = Number.isFinite(rawDx) ? rawDx : 0;
  let dy = Number.isFinite(rawDy) ? rawDy : 0;

  // Reject accidental micro-swipes / jitter; decay filter memory so leftovers don't stick
  const mag = Math.hypot(dx, dy);
  if (mag < cfg.deadZone) {
    const decay = Math.max(0.05, Math.min(1, cfg.smoothing));
    state.fx += (0 - state.fx) * decay;
    state.fy += (0 - state.fy) * decay;
    const outMag = Math.hypot(state.fx, state.fy);
    if (outMag < cfg.postSmoothDeadZone) {
      state.fx = 0;
      state.fy = 0;
      return { dx: 0, dy: 0, fx: 0, fy: 0 };
    }
    return { dx: 0, dy: 0, fx: state.fx, fy: state.fy };
  }

  // Clamp pathological spikes (pointer lock engage, OS momentum)
  dx = Math.max(-cfg.maxDelta, Math.min(cfg.maxDelta, dx));
  dy = Math.max(-cfg.maxDelta, Math.min(cfg.maxDelta, dy));

  const sens =
    (isMac ? cfg.macSensitivity : cfg.defaultSensitivity) * (pointerLocked ? 1 : cfg.unlockedScale);
  dx *= sens;
  dy *= sens;

  // Low-pass: blend toward new sample
  const a = Math.max(0.05, Math.min(1, cfg.smoothing));
  state.fx += (dx - state.fx) * a;
  state.fy += (dy - state.fy) * a;

  let outX = state.fx;
  let outY = state.fy;
  if (Math.hypot(outX, outY) < cfg.postSmoothDeadZone) {
    outX = 0;
    outY = 0;
  }

  return { dx: outX, dy: outY, fx: state.fx, fy: state.fy };
}

export function createPointerFilter(opts = {}) {
  const cfg = { ...POINTER_FILTER_DEFAULTS, ...opts };
  const state = { fx: 0, fy: 0 };
  let isMac = !!opts.isMac;

  return {
    get config() {
      return cfg;
    },
    setMac(v) {
      isMac = !!v;
    },
    reset() {
      state.fx = 0;
      state.fy = 0;
    },
    /**
     * @param {number} rawDx
     * @param {number} rawDy
     * @param {{ pointerLocked?: boolean }} [frame]
     */
    process(rawDx, rawDy, frame = {}) {
      return filterPointerDelta(rawDx, rawDy, state, {
        ...cfg,
        isMac,
        pointerLocked: frame.pointerLocked !== false,
      });
    },
  };
}
