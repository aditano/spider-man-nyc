import * as THREE from 'three';
import { City } from './City.js';
import { Player } from './Player.js';
import { CameraRig } from './CameraRig.js';
import { Input } from './Input.js';
import { GameAudio } from './Audio.js';
import { Collectibles } from './Collectibles.js';
import { clamp } from './math.js';

const QUALITY = {
  low: { pixelRatio: 1, shadows: false, far: 280 },
  medium: { pixelRatio: 1.25, shadows: true, far: 420 },
  high: { pixelRatio: 1.5, shadows: true, far: 560 },
};

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.quality = 'medium';
    this.running = false;
    this.timeOfDay = 0.28;
    this.daySpeed = 0.008;
    this.showFps = true;
    this.fps = 0;
    this._frames = 0;
    this._fpsT = 0;
    this._last = performance.now();
    this._toastTimer = 0;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.5, 500);
    this.input = new Input();
    this.audio = new GameAudio();
    this.city = new City(this.scene, this.quality);
    this.player = new Player(this.scene, this.city, this.audio);
    this.cameraRig = new CameraRig(this.camera, this.player);
    this.collectibles = new Collectibles(this.scene, this.city);

    this._bindUI();
    this._onResize();
    window.addEventListener('resize', () => this._onResize());
    this.applyQuality(this.quality);

    // Warm streaming around spawn
    this.city.update(this.player.position, 0.016, this.timeOfDay);

    this._exposeApi();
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
    };

    this.els.btnStart?.addEventListener('click', () => this.start());
    this.els.fpsToggle?.addEventListener('change', (e) => {
      this.showFps = e.target.checked;
      this.els.fps.style.visibility = this.showFps ? 'visible' : 'hidden';
    });
    this.els.quality?.addEventListener('change', (e) => this.applyQuality(e.target.value));

    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyH') this.els.controls?.classList.toggle('hidden');
      if (e.code === 'KeyQ') {
        const order = ['low', 'medium', 'high'];
        const next = order[(order.indexOf(this.quality) + 1) % order.length];
        if (this.els.quality) this.els.quality.value = next;
        this.applyQuality(next);
      }
    });
  }

  applyQuality(q) {
    this.quality = q in QUALITY ? q : 'medium';
    const cfg = QUALITY[this.quality];
    const pr = Math.min(window.devicePixelRatio || 1, cfg.pixelRatio);
    this.renderer.setPixelRatio(pr);
    this.renderer.shadowMap.enabled = cfg.shadows;
    this.camera.far = cfg.far;
    this.camera.updateProjectionMatrix();
    this.city.setQuality(this.quality);
    this.toast(`Quality: ${this.quality}`);
  }

  start() {
    this.running = true;
    this.els.start?.classList.add('hidden');
    this.els.start && (this.els.start.style.display = 'none');
    this.els.hud?.classList.remove('hidden');
    this.input.bind(this.canvas);
    this.audio.ensure();
    this.audio.startAmbience();
    this.canvas.focus?.();
    this._last = performance.now();
    this.toast('Hold Space to swing!');
  }

  toast(msg) {
    if (!this.els.toast) return;
    this.els.toast.textContent = msg;
    this.els.toast.classList.add('show');
    this._toastTimer = 1.6;
  }

  _onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  frame = (now) => {
    requestAnimationFrame(this.frame);
    const dt = clamp((now - this._last) / 1000, 0, 0.05);
    this._last = now;

    this._frames++;
    this._fpsT += dt;
    if (this._fpsT >= 0.5) {
      this.fps = Math.round(this._frames / this._fpsT);
      this._frames = 0;
      this._fpsT = 0;
      if (this.showFps && this.els.fps) this.els.fps.textContent = String(this.fps);
    }

    if (this.running) {
      this.timeOfDay = (this.timeOfDay + this.daySpeed * dt) % 1;
      const look = this.input.lookDelta();
      const cam = this.cameraRig.update(dt, look, true);
      this.player.update(dt, this.input, cam.yaw);
      this.city.update(this.player.position, dt, this.timeOfDay);
      this.collectibles.update(dt, this.player, this.audio, (m) => this.toast(m));

      if (this.els.speedLines) {
        this.els.speedLines.style.opacity = String(clamp(cam.speedLines, 0, 0.85));
      }
      if (this.els.reticle) {
        this.els.reticle.classList.toggle('can-swing', !!this.player.aimAnchor && !this.player.grounded);
        this.els.reticle.classList.toggle('can-zip', !!this.player.zipAim);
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
      // Idle camera orbit on title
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
    requestAnimationFrame(this.frame);
  }

  _exposeApi() {
    window.__GAME_API__ = {
      start: () => this.start(),
      getState: () => ({
        running: this.running,
        position: this.player.position.toArray(),
        velocity: this.player.velocity.toArray(),
        state: this.player.state,
        swinging: this.player.web.active,
        webLength: this.player.web.length,
        grounded: this.player.grounded,
        style: this.player.style,
        bags: this.player.bags,
        fps: this.fps,
        quality: this.quality,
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
        if (ok) this.input.keys.add('Space');
        return ok;
      },
      holdSwing: (held = true) => {
        if (held) this.input.keys.add('Space');
        else this.input.keys.delete('Space');
      },
      step: (n = 1) => {
        for (let i = 0; i < n; i++) {
          const dt = 1 / 60;
          this.player.update(dt, this.input, this.cameraRig.yaw);
          this.city.update(this.player.position, dt, this.timeOfDay);
        }
      },
      getFps: () => this.fps,
    };
  }
}
