export class Input {
  constructor() {
    this.keys = new Set();
    this.justPressed = new Set();
    this.mouse = { x: 0, y: 0, dx: 0, dy: 0, buttons: 0 };
    this.pointerLocked = false;
    this.gamepadIndex = null;
    this._bound = false;
  }

  bind(canvas) {
    if (this._bound) return;
    this._bound = true;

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
    });

    canvas.addEventListener('mousedown', (e) => {
      this.mouse.buttons |= 1 << e.button;
      if (e.button === 0 && !this.pointerLocked) {
        canvas.requestPointerLock?.();
      }
    });

    window.addEventListener('mouseup', (e) => {
      this.mouse.buttons &= ~(1 << e.button);
    });

    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas) {
        this.pointerLocked = true;
        this.mouse.dx += e.movementX;
        this.mouse.dy += e.movementY;
      } else {
        this.pointerLocked = false;
      }
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
    });

    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadIndex = e.gamepad.index;
    });
  }

  endFrame() {
    this.justPressed.clear();
    this.mouse.dx = 0;
    this.mouse.dy = 0;
  }

  down(code) {
    return this.keys.has(code);
  }

  pressed(code) {
    return this.justPressed.has(code);
  }

  axis() {
    let x = 0;
    let z = 0;
    if (this.down('KeyA')) x -= 1;
    if (this.down('KeyD')) x += 1;
    if (this.down('KeyW')) z -= 1;
    if (this.down('KeyS')) z += 1;

    const pad = this._pad();
    if (pad) {
      const lx = deadzone(pad.axes[0] || 0);
      const ly = deadzone(pad.axes[1] || 0);
      x += lx;
      z += ly;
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

    yaw += this.mouse.dx * 0.0022;
    pitch += this.mouse.dy * 0.0022;

    const pad = this._pad();
    if (pad) {
      yaw += deadzone(pad.axes[2] || 0) * 1.6;
      pitch += deadzone(pad.axes[3] || 0) * 1.6;
    }

    return { yaw, pitch };
  }

  jumpHeld() {
    const pad = this._pad();
    return this.down('Space') || !!(pad && pad.buttons[0]?.pressed);
  }

  jumpPressed() {
    const pad = this._pad();
    return this.pressed('Space') || !!(pad && pad.buttons[0]?.pressed && pad.buttons[0].value === 1);
  }

  sprintHeld() {
    const pad = this._pad();
    return this.down('ShiftLeft') || this.down('ShiftRight') || !!(pad && pad.buttons[10]?.pressed);
  }

  zipPressed() {
    const pad = this._pad();
    return this.pressed('KeyE') || !!(pad && pad.buttons[1]?.pressed);
  }

  launchPressed() {
    const pad = this._pad();
    return this.pressed('KeyF') || !!(pad && pad.buttons[2]?.pressed);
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
