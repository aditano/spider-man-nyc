/**
 * On-screen multi-touch controls: left joystick + action buttons + right-half look drag.
 */
export class TouchControls {
  constructor(root, input) {
    this.root = root;
    this.input = input;
    this.active = false;
    this._pointers = new Map(); // pointerId -> {role, ox, oy, x, y}
    this._lookId = null;
    this._stickId = null;
    this._built = false;
  }

  mount() {
    if (this._built) return;
    this._built = true;
    this.root.classList.remove('hidden');
    this.root.setAttribute('aria-hidden', 'false');

    this.stickBase = this.root.querySelector('#touch-stick');
    this.stickKnob = this.root.querySelector('#touch-stick-knob');
    this.btnSwing = this.root.querySelector('#btn-touch-swing');
    this.btnJump = this.root.querySelector('#btn-touch-jump');
    this.btnZip = this.root.querySelector('#btn-touch-zip');
    this.btnLaunch = this.root.querySelector('#btn-touch-launch');
    this.btnDive = this.root.querySelector('#btn-touch-dive');

    const zone = this.root;
    zone.addEventListener('pointerdown', this._onDown, { passive: false });
    window.addEventListener('pointermove', this._onMove, { passive: false });
    window.addEventListener('pointerup', this._onUp, { passive: false });
    window.addEventListener('pointercancel', this._onUp, { passive: false });

    // Fallback touch events when PointerEvent missing (older WebKit)
    if (!window.PointerEvent) {
      zone.addEventListener('touchstart', this._onTouchStart, { passive: false });
      window.addEventListener('touchmove', this._onTouchMove, { passive: false });
      window.addEventListener('touchend', this._onTouchEnd, { passive: false });
      window.addEventListener('touchcancel', this._onTouchEnd, { passive: false });
    }

    this.active = true;
  }

  hide() {
    this.root.classList.add('hidden');
    this.root.setAttribute('aria-hidden', 'true');
    this.active = false;
    this._resetAll();
  }

  _prevent(e) {
    e.preventDefault?.();
    e.stopPropagation?.();
  }

  _hitButton(target) {
    return target?.closest?.('[data-touch-action]');
  }

  _onDown = (e) => {
    if (!this.active) return;
    this._prevent(e);
    const btn = this._hitButton(e.target);
    if (btn) {
      this._pressButton(btn.dataset.touchAction, e.pointerId, true);
      btn.classList.add('pressed');
      btn.setPointerCapture?.(e.pointerId);
      this._pointers.set(e.pointerId, { role: 'button', action: btn.dataset.touchAction, el: btn });
      return;
    }

    const rect = this.stickBase.getBoundingClientRect();
    const inStick =
      e.clientX >= rect.left - 24 &&
      e.clientX <= rect.right + 24 &&
      e.clientY >= rect.top - 24 &&
      e.clientY <= rect.bottom + 24;

    if (inStick && this._stickId == null) {
      this._stickId = e.pointerId;
      this._pointers.set(e.pointerId, { role: 'stick', ox: rect.left + rect.width / 2, oy: rect.top + rect.height / 2 });
      this.stickBase.setPointerCapture?.(e.pointerId);
      this._updateStick(e.clientX, e.clientY);
      return;
    }

    // Right half look (or any remaining touch not on left stick)
    if (e.clientX > window.innerWidth * 0.42 && this._lookId == null) {
      this._lookId = e.pointerId;
      this._pointers.set(e.pointerId, { role: 'look', x: e.clientX, y: e.clientY });
    }
  };

  _onMove = (e) => {
    const p = this._pointers.get(e.pointerId);
    if (!p) return;
    this._prevent(e);
    if (p.role === 'stick') {
      this._updateStick(e.clientX, e.clientY);
    } else if (p.role === 'look') {
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      this.input.touchLook.dx += dx;
      this.input.touchLook.dy += dy;
    }
  };

  _onUp = (e) => {
    const p = this._pointers.get(e.pointerId);
    if (!p) return;
    this._prevent(e);
    if (p.role === 'stick') {
      this._stickId = null;
      this.input.touchAxis.x = 0;
      this.input.touchAxis.z = 0;
      this.stickKnob.style.transform = 'translate(-50%, -50%)';
    } else if (p.role === 'look') {
      this._lookId = null;
    } else if (p.role === 'button') {
      this._pressButton(p.action, e.pointerId, false);
      p.el?.classList.remove('pressed');
    }
    this._pointers.delete(e.pointerId);
  };

  _updateStick(clientX, clientY) {
    const rect = this.stickBase.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const max = rect.width * 0.38;
    const len = Math.hypot(dx, dy) || 1;
    if (len > max) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    this.stickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    this.input.touchAxis.x = dx / max;
    this.input.touchAxis.z = dy / max;
  }

  _pressButton(action, _id, down) {
    const map = {
      swing: 'touchSwing',
      jump: 'touchJump',
      zip: 'touchZip',
      launch: 'touchLaunch',
      dive: 'touchDive',
    };
    const key = map[action];
    if (!key) return;
    if (action === 'zip' || action === 'launch' || action === 'jump') {
      if (down) {
        this.input[key] = true;
        this.input._touchJust.add(action);
      } else {
        this.input[key] = false;
      }
    } else {
      this.input[key] = down;
    }
  }

  _resetAll() {
    this._pointers.clear();
    this._stickId = null;
    this._lookId = null;
    this.input.touchAxis.x = 0;
    this.input.touchAxis.z = 0;
    this.input.touchSwing = false;
    this.input.touchJump = false;
    this.input.touchZip = false;
    this.input.touchLaunch = false;
    this.input.touchDive = false;
    this.input.touchLook.dx = 0;
    this.input.touchLook.dy = 0;
  }

  // --- touch event fallbacks ---
  _onTouchStart = (e) => {
    for (const t of e.changedTouches) {
      this._onDown({
        pointerId: t.identifier,
        clientX: t.clientX,
        clientY: t.clientY,
        target: document.elementFromPoint(t.clientX, t.clientY),
        preventDefault: () => e.preventDefault(),
        stopPropagation: () => e.stopPropagation(),
      });
    }
  };

  _onTouchMove = (e) => {
    for (const t of e.changedTouches) {
      this._onMove({
        pointerId: t.identifier,
        clientX: t.clientX,
        clientY: t.clientY,
        preventDefault: () => e.preventDefault(),
      });
    }
  };

  _onTouchEnd = (e) => {
    for (const t of e.changedTouches) {
      this._onUp({
        pointerId: t.identifier,
        clientX: t.clientX,
        clientY: t.clientY,
        preventDefault: () => e.preventDefault(),
      });
    }
  };
}
