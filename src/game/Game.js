import * as THREE from 'three';
import { City } from './City.js';
import { Player } from './Player.js';
import { CameraRig } from './CameraRig.js';
import { Input } from './Input.js';
import { GameAudio } from './Audio.js';
import { Collectibles } from './Collectibles.js';
import { TouchControls } from './TouchControls.js';
import { isTouchPrimary, supportsElementFullscreen, requestFullscreen, exitFullscreen, isFullscreen } from './device.js';
import { clamp } from './math.js';
import { WEB_MAX } from './Player.js';

const QUALITY = {
  low: { pixelRatio: 1.25, shadows: false, far: 240, antialias: false },
  medium: { pixelRatio: 1.5, shadows: true, far: 420, antialias: true },
  high: { pixelRatio: 1.75, shadows: true, far: 560, antialias: true },
};

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.isTouch = isTouchPrimary();
    this.quality = this.isTouch ? 'low' : 'medium';
    this.running = false;
    this.paused = false;
    this.timeOfDay = 0.28;
    this.daySpeed = 0.008;
    this.showFps = true;
    this.fps = 0;
    this._frames = 0;
    this._fpsT = 0;
    this._last = performance.now();
    this._toastTimer = 0;
    this._lowFpsAccum = 0;
    this._autoQuality = this.isTouch;
    this._raf = 0;
    this._missToastCooldown = 0;

    const cfg = QUALITY[this.quality];
    // Prefer WebGL2 when available (Safari 15+); Three falls back to WebGL1 automatically.
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: cfg.antialias,
      powerPreference: this.isTouch ? 'default' : 'high-performance',
      alpha: false,
      stencil: false,
      depth: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = cfg.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Cap DPR — mobile ~1.5 max
    const dprCap = this.isTouch ? Math.min(cfg.pixelRatio, 1.5) : cfg.pixelRatio;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.5, cfg.far);
    this.input = new Input();
    this.audio = new GameAudio();
    this.city = new City(this.scene, this.quality);
    this.player = new Player(this.scene, this.city, this.audio);
    this.cameraRig = new CameraRig(this.camera, this.player);
    this.collectibles = new Collectibles(this.scene, this.city);
    this.touchControls = null;

    this._bindUI();
    this._bindLifecycle();
    this._onResize();
    window.addEventListener('resize', () => this._onResize());
    window.addEventListener('orientationchange', () => setTimeout(() => this._onResize(), 120));
    this.applyQuality(this.quality, { silent: true });

    this.city.update(this.player.position, 0.016, this.timeOfDay);
    this._exposeApi();
    this._setupTouchUi();
  }

  _setupTouchUi() {
    document.documentElement.classList.toggle('touch-device', this.isTouch);
    const kbHowto = document.getElementById('howto-keyboard');
    const touchHowto = document.getElementById('howto-touch');
    if (this.isTouch) {
      kbHowto?.classList.add('hidden');
      touchHowto?.classList.remove('hidden');
      this.els.controls?.classList.add('hidden');
    } else {
      touchHowto?.classList.add('hidden');
      kbHowto?.classList.remove('hidden');
    }
    this._updateRotateHint();
  }

  _bindUI() {
    this.els = {
      start: document.getElementById('start-screen'),
      hud: document.getElementById('hud'),
      style: document.getElementById('style-score'),
      bags: document.getElementById('bag-count'),
      combo: document.getElementById('combo-count'),
      fps: document.getElementById('fps-value'),
      fpsToggle: document.getElementById('fps-toggle'),
      quality: document.getElementById('quality-select'),
      reticle: document.getElementById('reticle'),
      controls: document.getElementById('controls-overlay'),
      speedLines: document.getElementById('speed-lines'),
      toast: document.getElementById('toast'),
      minimap: document.getElementById('minimap-canvas'),
      btnStart: document.getElementById('btn-start'),
      touchRoot: document.getElementById('touch-controls'),
      rotateHint: document.getElementById('rotate-hint'),
      btnFullscreen: document.getElementById('btn-fullscreen'),
    };

    if (this.els.quality) this.els.quality.value = this.quality;

    this.els.btnStart?.addEventListener(
      'pointerdown',
      (e) => {
        e.preventDefault();
        this.audio.unlock();
      },
      { passive: false },
    );
    this.els.btnStart?.addEventListener('click', () => this.start());

    this.els.fpsToggle?.addEventListener('change', (e) => {
      this.showFps = e.target.checked;
      this.els.fps.style.visibility = this.showFps ? 'visible' : 'hidden';
    });
    this.els.quality?.addEventListener('change', (e) => {
      this._autoQuality = false;
      this.applyQuality(e.target.value);
    });

    if (this.els.btnFullscreen) {
      if (supportsElementFullscreen()) {
        this.els.btnFullscreen.classList.remove('hidden');
        this.els.btnFullscreen.addEventListener('click', () => {
          if (isFullscreen()) exitFullscreen().catch(() => {});
          else requestFullscreen(document.documentElement).catch(() => {});
        });
      } else {
        this.els.btnFullscreen.classList.add('hidden');
      }
    }

    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyH' && !this.isTouch) this.els.controls?.classList.toggle('hidden');
      if (e.code === 'KeyQ') {
        const order = ['low', 'medium', 'high'];
        const next = order[(order.indexOf(this.quality) + 1) % order.length];
        if (this.els.quality) this.els.quality.value = next;
        this._autoQuality = false;
        this.applyQuality(next);
      }
    });
  }

  _bindLifecycle() {
    document.addEventListener('visibilitychange', () => {
      // Headless WebKit often reports hidden; keep rendering under automation.
      if (navigator.webdriver) return;
      if (document.hidden) this._pause();
      else this._resume();
    });
    window.addEventListener('pagehide', () => {
      if (navigator.webdriver) return;
      this._pause();
    });
    window.addEventListener('pageshow', (e) => {
      // bfcache restore
      if (e.persisted) this._resume();
    });
  }

  _pause() {
    this.paused = true;
    this.audio.pause();
  }

  _resume() {
    this.paused = false;
    this._last = performance.now();
    if (this.running) this.audio.resume();
  }

  applyQuality(q, { silent = false } = {}) {
    this.quality = q in QUALITY ? q : 'medium';
    const cfg = QUALITY[this.quality];
    const cap = this.isTouch ? Math.min(cfg.pixelRatio, 1.5) : cfg.pixelRatio;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    this.renderer.shadowMap.enabled = cfg.shadows && !this.isTouch;
    this.camera.far = this.isTouch && this.quality === 'low' ? 200 : cfg.far;
    this.camera.updateProjectionMatrix();
    this.city.setQuality(this.quality);
    if (this.els.quality) this.els.quality.value = this.quality;
    if (!silent) this.toast(`Quality: ${this.quality}`);
  }

  start() {
    this.running = true;
    this.paused = false;
    this.els.start?.classList.add('hidden');
    if (this.els.start) this.els.start.style.display = 'none';
    this.els.hud?.classList.remove('hidden');
    this.input.bind(this.canvas, { enablePointerLock: !this.isTouch });
    this.audio.unlock().then(() => this.audio.startAmbience());
    this.canvas.focus?.();
    this._last = performance.now();

    if (this.isTouch && this.els.touchRoot) {
      this.touchControls = new TouchControls(this.els.touchRoot, this.input);
      this.touchControls.mount();
      this.toast('Hold SWING to web!');
    } else {
      this.toast('Hold Space or click a building to swing!');
    }
  }

  toast(msg) {
    if (!this.els.toast) return;
    this.els.toast.textContent = msg;
    this.els.toast.classList.add('show');
    this._toastTimer = 1.6;
  }

  _haptic(ms = 12) {
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* unsupported */
    }
  }

  _updateRotateHint() {
    const hint = this.els.rotateHint;
    if (!hint) return;
    const portrait = window.innerHeight > window.innerWidth;
    hint.classList.toggle('show', this.isTouch && portrait);
  }

  /**
   * Click / tap-click on a building shoots a web to that exact hit point.
   * Works with pointer lock off (NDC from client coords) or on (screen center).
   */
  _handleClickWeb() {
    if (this.isTouch) return;
    const click = this.input.consumeClick();
    if (!click) return;

    // Second click releases an active click-swing
    if (this.player.web.active && this.input.clickSwing) {
      this.input.clickSwing = false;
      this.player._detachWeb(true);
      return;
    }

    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3();
    if (click.pointerLocked) {
      this.camera.getWorldDirection(dir);
    } else {
      const rect = this.canvas.getBoundingClientRect();
      const ndcX = ((click.x - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      const ndcY = -(((click.y - rect.top) / Math.max(rect.height, 1)) * 2 - 1);
      dir.set(ndcX, ndcY, 0.5).unproject(this.camera).sub(origin).normalize();
    }

    const hit = this.city.raycastBuildings(origin, dir, WEB_MAX);
    if (!hit) {
      this.toast('No building in range');
      this.els.reticle?.classList.add('no-anchor');
      setTimeout(() => this.els.reticle?.classList.remove('no-anchor'), 180);
      return;
    }

    // Prefer attaching while airborne; from ground, hop into the swing
    if (this.player.grounded) {
      this.player.velocity.y = Math.max(this.player.velocity.y, 10);
      this.player.grounded = false;
      this.player.state = 'air';
    }

    const ok = this.player.attachWebAtPoint(hit, { maxRange: WEB_MAX });
    if (ok) {
      this.input.clickSwing = true;
      this._haptic(16);
      this.els.reticle?.classList.add('flash', 'attached');
      setTimeout(() => this.els.reticle?.classList.remove('flash'), 160);
    } else {
      this.toast('Out of web range');
    }
  }

  _onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this._updateRotateHint();
  }

  _maybeAutoQuality(dt) {
    if (!this._autoQuality || !this.isTouch) return;
    if (this.fps > 0 && this.fps < 30) {
      this._lowFpsAccum += dt;
      if (this._lowFpsAccum > 2.5 && this.quality !== 'low') {
        this.applyQuality('low');
        this._lowFpsAccum = 0;
        this.toast('Auto quality: Low');
      }
    } else {
      this._lowFpsAccum = Math.max(0, this._lowFpsAccum - dt);
    }
  }

  frame = (now) => {
    this._raf = requestAnimationFrame(this.frame);
    if (this.paused) {
      this._last = now;
      return;
    }

    const dt = clamp((now - this._last) / 1000, 0, 0.05);
    this._last = now;

    this._frames++;
    this._fpsT += dt;
    if (this._fpsT >= 0.5) {
      this.fps = Math.round(this._frames / this._fpsT);
      this._frames = 0;
      this._fpsT = 0;
      if (this.showFps && this.els.fps) this.els.fps.textContent = String(this.fps);
      this._maybeAutoQuality(0.5);
    }

    if (this.running) {
      this.timeOfDay = (this.timeOfDay + this.daySpeed * dt) % 1;
      const look = this.input.lookDelta();
      const cam = this.cameraRig.update(dt, look, true);
      this._handleClickWeb();
      this.player._aimOpts.generous = this.isTouch;
      this.player.update(dt, this.input, cam.yaw, this.cameraRig.pitch, this.player._aimOpts);
      this.city.update(this.player.position, dt, this.timeOfDay);
      this.collectibles.update(dt, this.player, this.audio, (m) => this.toast(m));

      if (this.els.speedLines) {
        this.els.speedLines.style.opacity = String(clamp(cam.speedLines, 0, 0.85));
      }

      const canSwing =
        !!this.player.aimAnchor && (!this.player.grounded || this.input.jumpHeld());
      if (this.els.reticle) {
        this.els.reticle.classList.toggle('can-swing', canSwing && !this.player.web.active);
        this.els.reticle.classList.toggle('can-zip', !!this.player.zipAim);
        this.els.reticle.classList.toggle('attached', !!this.player.web.active);
        this.els.reticle.classList.toggle(
          'no-anchor',
          !!this.player.missedAnchor && !this.player.web.active,
        );
      }

      if (this.player.justAttached) {
        this._haptic(18);
        this.els.reticle?.classList.add('flash');
        setTimeout(() => this.els.reticle?.classList.remove('flash'), 140);
      }

      if (this._missToastCooldown > 0) this._missToastCooldown -= dt;
      if (this.player.missedAnchor && this._missToastCooldown <= 0) {
        this.toast('No anchor — face a building');
        this._missToastCooldown = 1.4;
        this._haptic(8);
      }

      if (this.els.style) this.els.style.textContent = String(this.player.style);
      if (this.els.bags) this.els.bags.textContent = `${this.player.bags} / 12`;
      if (this.els.combo) this.els.combo.textContent = `x${this.player.combo}`;

      if (this.els.minimap) {
        const ctx = this.els.minimap.getContext('2d');
        this.city.drawMinimap(ctx, this.player);
      }

      if (this._toastTimer > 0) {
        this._toastTimer -= dt;
        if (this._toastTimer <= 0) this.els.toast?.classList.remove('show');
      }

      this.input.endFrame();
    } else {
      this.timeOfDay = (this.timeOfDay + 0.002 * dt) % 1;
      this.city.update(this.player.position, dt, this.timeOfDay);
      this.camera.position.set(
        this.player.position.x + Math.cos(now * 0.00015) * 40,
        35,
        this.player.position.z + Math.sin(now * 0.00015) * 40,
      );
      this.camera.lookAt(this.player.position.x, 20, this.player.position.z);
    }

    this.renderer.render(this.scene, this.camera);
  };

  begin() {
    this._raf = requestAnimationFrame(this.frame);
  }

  _exposeApi() {
    window.__GAME_API__ = {
      start: () => this.start(),
      getState: () => ({
        running: this.running,
        paused: this.paused,
        position: this.player.position.toArray(),
        velocity: this.player.velocity.toArray(),
        state: this.player.state,
        swinging: this.player.web.active,
        webLength: this.player.web.length,
        grounded: this.player.grounded,
        hasAimAnchor: !!this.player.aimAnchor,
        style: this.player.style,
        bags: this.player.bags,
        fps: this.fps,
        quality: this.quality,
        isTouch: this.isTouch,
      }),
      move: (x, z) => {
        this.player.velocity.x += x;
        this.player.velocity.z += z;
        this.player.grounded = true;
        this.player.state = 'ground';
      },
      setPosition: (x, y, z) => {
        this.player.position.set(x, y, z);
        this.player.mesh.position.copy(this.player.position);
        this.city.update(this.player.position, 0.016, this.timeOfDay);
      },
      trySwing: () => {
        this.player.grounded = false;
        this.player.position.y = Math.max(this.player.position.y, 22);
        this.player.velocity.set(8, 2, -14);
        this.city.update(this.player.position, 0.016, this.timeOfDay);
        const ok = this.player.forceAttachNearest();
        if (ok) {
          this.input.keys.add('Space');
          this.input.touchSwing = true;
        }
        return ok;
      },
      clickWebAt: (clientX, clientY) => {
        this.input.pointerClick = {
          x: clientX,
          y: clientY,
          pointerLocked: false,
        };
        this._handleClickWeb();
        return {
          swinging: this.player.web.active,
          clickSwing: this.input.clickSwing,
        };
      },
      getCamera: () => ({
        yaw: this.cameraRig.yaw,
        pitch: this.cameraRig.pitch,
        lookYawOffset: this.cameraRig.lookYawOffset,
        fov: this.cameraRig.fov,
      }),
      holdSwing: (held = true) => {
        if (held) {
          this.input.keys.add('Space');
          this.input.touchSwing = true;
        } else {
          this.input.keys.delete('Space');
          this.input.touchSwing = false;
        }
      },
      setTouchAxis: (x, z) => {
        this.input.touchAxis.x = x;
        this.input.touchAxis.z = z;
      },
      setTouchSwing: (held) => {
        this.input.touchSwing = !!held;
        if (held) this.input._touchJust.add('swing');
      },
      step: (n = 1) => {
        for (let i = 0; i < n; i++) {
          const dt = 1 / 60;
          this.player._aimOpts.generous = this.isTouch;
          this.player.update(
            dt,
            this.input,
            this.cameraRig.yaw,
            this.cameraRig.pitch,
            this.player._aimOpts,
          );
          this.city.update(this.player.position, dt, this.timeOfDay);
        }
      },
      getFps: () => this.fps,
      isTouch: () => this.isTouch,
    };
  }
}
