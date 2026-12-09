/**
 * On-screen multi-touch controls: left joystick + action buttons + right-half look drag.
 * Tracks pointers by id so slide-off the button keeps the action held until pointerup.
 */
export class TouchControls {
  constructor(root, input) {
    this.root = root;
    this.input = input;
    this.active = false;
    this._pointers = new Map(); // pointerId -> {role, ...}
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
    this.actions = this.root.querySelector('#touch-actions');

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

  _tryCapture(el, pointerId) {
    try {
      el?.setPointerCapture?.(pointerId);
    } catch {
      /* Synthetic / already-released pointers — keep tracking by id instead */
    }
  }

  _hitButton(target) {
    return target?.closest?.('[data-touch-action]');
  }

  /** Generous hit pads so thumbs don't miss SWING into look-drag. */
  _nearestButton(clientX, clientY) {
    const buttons = [this.btnSwing, this.btnJump, this.btnZip, this.btnLaunch, this.btnDive];
    let best = null;
    let bestD = Infinity;
    for (const b of buttons) {
      if (!b) continue;
      const r = b.getBoundingClientRect();
      const cx = Math.min(Math.max(clientX, r.left), r.right);
      const cy = Math.min(Math.max(clientY, r.top), r.bottom);
      const d = Math.hypot(clientX - cx, clientY - cy);
      const pad = b === this.btnSwing ? 36 : 20;
      if (d <= pad && d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best;
  }

  _inActionsZone(clientX, clientY) {
    if (!this.actions) return false;
    const r = this.actions.getBoundingClientRect();
    return (
      clientX >= r.left - 28 &&
      clientX <= r.right + 28 &&
      clientY >= r.top - 28 &&
      clientY <= r.bottom + 28
    );
  }

  _onDown = (e) => {
    if (!this.active) return;
    this._prevent(e);

    let btn = this._hitButton(e.target);
    if (!btn) btn = this._nearestButton(e.clientX, e.clientY);

    if (btn) {
      this._pressButton(btn.dataset.touchAction, e.pointerId, true);
      btn.classList.add('pressed');
      this._tryCapture(btn, e.pointerId);
      this._pointers.set(e.pointerId, { role: 'button', action: btn.dataset.touchAction, el: btn });
      return;
    }

    const rect = this.stickBase.getBoundingClientRect();
    const inStick =
      e.clientX >= rect.left - 28 &&
      e.clientX <= rect.right + 28 &&
      e.clientY >= rect.top - 28 &&
      e.clientY <= rect.bottom + 28;

    if (inStick && this._stickId == null) {
      this._stickId = e.pointerId;
      this._pointers.set(e.pointerId, {
        role: 'stick',
        ox: rect.left + rect.width / 2,
        oy: rect.top + rect.height / 2,
      });
      this._tryCapture(this.stickBase, e.pointerId);
      this._updateStick(e.clientX, e.clientY);
      return;
    }

    // Right-half look — never steal touches meant for the action cluster
    if (
      e.clientX > window.innerWidth * 0.42 &&
      this._lookId == null &&
      !this._inActionsZone(e.clientX, e.clientY)
    ) {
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
    // button: keep held regardless of finger position (tracked by pointerId)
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

    // Edge-triggered actions (incl. SWING so grounded jumpPressed works)
    if (action === 'zip' || action === 'launch' || action === 'jump' || action === 'swing') {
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
