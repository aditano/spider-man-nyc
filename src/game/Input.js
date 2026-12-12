import { createPointerFilter, isMacLike } from './pointerFilter.js';

export class Input {
  constructor() {
    this.keys = new Set();
    this.justPressed = new Set();
    this.mouse = { x: 0, y: 0, dx: 0, dy: 0, buttons: 0 };
    this.pointerLocked = false;
    this.wantPointerLock = false;
    this.gamepadIndex = null;
    this._bound = false;

    // Click-to-web: set on short click, consumed by Game/Player
    this.pointerClick = null;
    this._pressOrigin = null;
    this._dragPixels = 0;
    this._clickDragThreshold = 8;

    this._isMac = false;
    this._pointerFilter = createPointerFilter({ isMac: false });
    this._rawAccum = { dx: 0, dy: 0 };

    // Touch state (filled by TouchControls)
    this.touchAxis = { x: 0, z: 0 };
    this.touchLook = { dx: 0, dy: 0 };
    this.touchSwing = false;
    this.touchJump = false;
    this.touchZip = false;
    this.touchLaunch = false;
    this.touchDive = false;
    /** Held after click-to-web until click-release or landing. */
    this.clickSwing = false;
    this._touchJust = new Set();
  }

  bind(canvas, { enablePointerLock = false } = {}) {
    if (this._bound) return;
    this._bound = true;
    this.wantPointerLock = !!enablePointerLock;
    this.canvas = canvas;

    this._isMac = isMacLike(
      typeof navigator !== 'undefined' ? navigator.userAgent : '',
      typeof navigator !== 'undefined' ? navigator.platform : '',
    );
    this._pointerFilter.setMac(this._isMac);

    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (!this.keys.has(e.code)) this.justPressed.add(e.code);
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.justPressed.clear();
      this._touchJust.clear();
      this._rawAccum.dx = 0;
      this._rawAccum.dy = 0;
      this._pointerFilter.reset();
      this._pressOrigin = null;
      this._dragPixels = 0;
    });

    const onPointerDown = (e) => {
      if (e.pointerType === 'touch') return;
      this.mouse.buttons |= 1 << (e.button || 0);
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;

      if (e.button === 0) {
        this._pressOrigin = { x: e.clientX, y: e.clientY };
        this._dragPixels = 0;
      }

      // Pointer lock is optional. On Mac trackpads, prefer unlocked click-to-web + drag-look.
      // Non-Mac: Alt/double-click can still opt into lock without stealing every web click.
      if (
        this.wantPointerLock &&
        e.button === 0 &&
        canvas.requestPointerLock &&
        !this._isMac &&
        (e.altKey || e.detail >= 2)
      ) {
        try {
          canvas.requestPointerLock();
        } catch {
          /* ignore — Safari / permissions */
        }
      }
    };

    const onPointerUp = (e) => {
      if (e.pointerType === 'touch') return;
      this.mouse.buttons &= ~(1 << (e.button || 0));

      if (e.button === 0 && this._pressOrigin) {
        const isClick = this._dragPixels < this._clickDragThreshold;
        if (isClick) {
          this.pointerClick = {
            x: e.clientX,
            y: e.clientY,
            pointerLocked: document.pointerLockElement === canvas,
          };
        }
        this._pressOrigin = null;
        this._dragPixels = 0;
      }
    };

    const onPointerMove = (e) => {
      if (e.pointerType === 'touch') return;

      const locked = document.pointerLockElement === canvas;
      this.pointerLocked = locked;

      const mx = e.movementX || 0;
      const my = e.movementY || 0;

      if (this._pressOrigin && (this.mouse.buttons & 1)) {
        this._dragPixels = Math.max(
          this._dragPixels,
          Math.hypot(e.clientX - this._pressOrigin.x, e.clientY - this._pressOrigin.y),
        );
      }

      if (locked) {
        this._rawAccum.dx += mx;
        this._rawAccum.dy += my;
      } else if (this.mouse.buttons & 1) {
        // Free-look drag without pointer lock (MacBook trackpad primary path)
        this._rawAccum.dx += mx;
        this._rawAccum.dy += my;
      }

      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
    };

    // Prevent browser gesture zoom / back-swipe while dragging on trackpad over canvas
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey) e.preventDefault();
      },
      { passive: false },
    );

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointermove', onPointerMove);

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === canvas;
      if (!this.pointerLocked) this._pointerFilter.reset();
    });

    // Mouse fallbacks if PointerEvent missing
    if (!window.PointerEvent) {
      canvas.addEventListener('mousedown', (e) =>
        onPointerDown({ ...e, pointerType: 'mouse', button: e.button }),
      );
      window.addEventListener('mouseup', (e) =>
        onPointerUp({ ...e, pointerType: 'mouse', button: e.button }),
      );
      window.addEventListener('mousemove', (e) =>
        onPointerMove({
          ...e,
          pointerType: 'mouse',
          movementX: e.movementX,
          movementY: e.movementY,
          clientX: e.clientX,
          clientY: e.clientY,
        }),
      );
    }

    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadIndex = e.gamepad.index;
    });
  }

  endFrame() {
    this.justPressed.clear();
    this._touchJust.clear();
    this.mouse.dx = 0;
    this.mouse.dy = 0;
    this.touchLook.dx = 0;
    this.touchLook.dy = 0;
    this.pointerClick = null;
    this._rawAccum.dx = 0;
    this._rawAccum.dy = 0;
  }

  down(code) {
    return this.keys.has(code);
  }

  pressed(code) {
    return this.justPressed.has(code);
  }

  consumeClick() {
    const c = this.pointerClick;
    this.pointerClick = null;
    return c;
  }

  axis() {
    let x = 0;
    let z = 0;
    if (this.down('KeyA')) x -= 1;
    if (this.down('KeyD')) x += 1;
    if (this.down('KeyW')) z -= 1;
    if (this.down('KeyS')) z += 1;

    x += this.touchAxis.x;
    z += this.touchAxis.z;

    const pad = this._pad();
    if (pad) {
      x += deadzone(pad.axes[0] || 0);
      z += deadzone(pad.axes[1] || 0);
    }

    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    return { x, z };
  }

  lookDelta() {
    let yaw = 0;
    let pitch = 0;

    if (this.down('ArrowLeft')) yaw -= 1;
    if (this.down('ArrowRight')) yaw += 1;
    if (this.down('ArrowUp')) pitch -= 1;
    if (this.down('ArrowDown')) pitch += 1;

    // Filter accumulated raw pointer motion once per frame (zeros clear prior look)
    const filtered = this._pointerFilter.process(this._rawAccum.dx, this._rawAccum.dy, {
      pointerLocked: this.pointerLocked,
    });
    this.mouse.dx = filtered.dx;
    this.mouse.dy = filtered.dy;
    this._rawAccum.dx = 0;
    this._rawAccum.dy = 0;

    const lookScale = this._isMac ? 0.00185 : 0.0022;
    yaw += this.mouse.dx * lookScale;
    pitch += this.mouse.dy * lookScale;
    yaw += this.touchLook.dx * 0.0045;
    pitch += this.touchLook.dy * 0.0045;

    const pad = this._pad();
    if (pad) {
      yaw += deadzone(pad.axes[2] || 0) * 1.6;
      pitch += deadzone(pad.axes[3] || 0) * 1.6;
    }

    return { yaw, pitch };
  }

  jumpHeld() {
    const pad = this._pad();
    return (
      this.down('Space') ||
      this.touchSwing ||
      this.touchJump ||
      this.clickSwing ||
      !!(pad && pad.buttons[0]?.pressed)
    );
  }

  jumpPressed() {
    const pad = this._pad();
    return (
      this.pressed('Space') ||
      this._touchJust.has('jump') ||
      this._touchJust.has('swing') ||
      !!(pad && pad.buttons[0]?.pressed && pad.buttons[0].value === 1)
    );
  }

  sprintHeld() {
    const pad = this._pad();
    return this.down('ShiftLeft') || this.down('ShiftRight') || this.touchDive || !!(pad && pad.buttons[10]?.pressed);
  }

  zipPressed() {
    const pad = this._pad();
    return this.pressed('KeyE') || this._touchJust.has('zip') || !!(pad && pad.buttons[1]?.pressed);
  }

  launchPressed() {
    const pad = this._pad();
    return this.pressed('KeyF') || this._touchJust.has('launch') || !!(pad && pad.buttons[2]?.pressed);
  }

  _pad() {
    if (this.gamepadIndex == null) return null;
    const pads = navigator.getGamepads?.();
    return pads?.[this.gamepadIndex] || null;
  }
}

function deadzone(v, dz = 0.18) {
  return Math.abs(v) < dz ? 0 : v;
}
