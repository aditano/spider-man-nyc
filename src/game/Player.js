import * as THREE from 'three';
import { createHero, animateHero } from './Hero.js';
import { clamp, damp } from './math.js';

const GRAVITY = 28;
const GROUND_ACCEL = 55;
const AIR_ACCEL = 28;
const MAX_GROUND = 14;
const MAX_SPRINT = 22;
const JUMP_V = 12;
export const WEB_MAX = 90;
const ZIP_SPEED = 55;

export class Player {
  constructor(scene, city, audio) {
    this.city = city;
    this.audio = audio;
    this.mesh = createHero();
    scene.add(this.mesh);

    this.position = new THREE.Vector3(8, 2, 24);
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0.18;
    this.state = 'ground'; // ground | air | swinging | wallRun | wallCrawl | zip | diving
    this.grounded = true;
    this.onLedge = false;
    this.wallNormal = null;

    this.web = {
      active: false,
      pivot: null,
      visual: null,
      length: 0,
      softT: 0,
      line: null,
    };
    this.zip = { active: false, target: null, t: 0 };
    this.aimAnchor = null;
    this.zipAim = null;
    this.missedAnchor = false;
    this.justAttached = false;
    this._aimOpts = { cameraYaw: 0, cameraPitch: 0.28, generous: false };
    this._camForward = new THREE.Vector3();
    this._clickMarkerT = 0;

    this.style = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.airTime = 0;
    this.bags = 0;

    this._makeWebLine(scene);
    this._makeAimMarker(scene);
    this.mesh.position.copy(this.position);
  }

  _makeWebLine(scene) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 10, 0),
    ]);
    const mat = new THREE.LineBasicMaterial({
      color: 0xe8f1ff,
      transparent: true,
      opacity: 0.95,
      depthTest: true,
    });
    this.web.line = new THREE.Line(geo, mat);
    this.web.line.visible = false;
    scene.add(this.web.line);
  }

  _makeAimMarker(scene) {
    const geo = new THREE.SphereGeometry(0.55, 10, 10);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
    });
    this.aimMarker = new THREE.Mesh(geo, mat);
    this.aimMarker.visible = false;
    this.aimMarker.renderOrder = 10;
    scene.add(this.aimMarker);
  }

  get forward() {
    return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  get lookDir() {
    const c = Math.cos(this.pitch);
    return new THREE.Vector3(
      -Math.sin(this.yaw) * c,
      -Math.sin(this.pitch),
      -Math.cos(this.yaw) * c,
    );
  }

  get horizontalSpeed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  get speed() {
    return this.velocity.length();
  }

  update(dt, input, cameraYaw, cameraPitch = 0.28, aimOpts = null) {
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    if (this.comboTimer <= 0) this.combo = 0;
    this.justAttached = false;
    this.missedAnchor = false;

    // Camera relative move
    const axis = input.axis();
    const moveYaw = cameraYaw;
    const wish = new THREE.Vector3(
      axis.x * Math.cos(moveYaw) + axis.z * Math.sin(moveYaw),
      0,
      -axis.x * Math.sin(moveYaw) + axis.z * Math.cos(moveYaw),
    );
    if (wish.lengthSq() > 0) {
      wish.normalize();
      if (this.state !== 'swinging' && this.state !== 'zip') {
        this.yaw = damp(this.yaw, Math.atan2(-wish.x, -wish.z), 10, dt);
      }
    }

    // Aim with camera facing (mobile has no mouse) + optional generous cone
    const opts = aimOpts || this._aimOpts;
    opts.cameraYaw = cameraYaw;
    opts.cameraPitch = cameraPitch;
    this._camForward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    this.aimAnchor = this.city.findSwingAnchor(this.position, this._camForward, true, opts);
    this.zipAim = this.city.findZipTarget(this.position, this.lookDir);

    if (this.zip.active) {
      this._updateZip(dt);
    } else if (this.web.active) {
      this._updateSwing(dt, input, wish);
    } else if (this.state === 'wallRun' || this.state === 'wallCrawl') {
      this._updateWall(dt, input, wish);
    } else {
      this._updateFree(dt, input, wish);
    }

    // Collisions
    const beforeY = this.velocity.y;
    const col = this.city.resolveCollisions(this.position, 0.6);
    this.grounded = col.grounded;
    this.onLedge = col.onLedge;
    this.wallNormal = col.wallNormal;

    if (this.grounded && beforeY < -2) {
      this.audio.land();
      if (this.state === 'diving' || this.state === 'air' || this.state === 'swinging') {
        this._addStyle(50, 'Landing');
      }
    }

    if (this.grounded && this.state !== 'wallCrawl') {
      if (this.velocity.y < 0) this.velocity.y = 0;
      if (this.state === 'air' || this.state === 'diving' || this.state === 'swinging') {
        this.state = 'ground';
        this._detachWeb(false);
        input.clickSwing = false;
      }
    } else if (!this.grounded && (this.state === 'ground')) {
      this.state = 'air';
    }

    // Wall run / crawl entry
    if (
      !this.grounded &&
      col.wallNormal &&
      !this.web.active &&
      !this.zip.active &&
      this.horizontalSpeed > 6 &&
      Math.abs(this.velocity.y) < 18
    ) {
      if (input.jumpHeld()) {
        this.state = 'wallCrawl';
      } else if (this.state !== 'wallRun') {
        this.state = 'wallRun';
        this._addStyle(80, 'Wall Run');
      }
    } else if (
      (this.state === 'wallRun' || this.state === 'wallCrawl') &&
      (!col.wallNormal || this.grounded)
    ) {
      this.state = this.grounded ? 'ground' : 'air';
    }

    // Point launch off ledge
    if (input.launchPressed() && (this.onLedge || this.grounded)) {
      this.velocity.y = Math.max(this.velocity.y, 16);
      this.velocity.addScaledVector(this.forward, 18);
      this.grounded = false;
      this.state = 'air';
      this._addStyle(120, 'Point Launch');
      this.audio.zip();
    }

    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;
    if (this.state === 'diving') this.mesh.rotation.x = 0.85;
    else if (this.state === 'wallRun' && this.wallNormal) {
      this.mesh.rotation.z = this.wallNormal.x * 0.4;
    } else {
      this.mesh.rotation.x = 0;
      this.mesh.rotation.z = 0;
    }

    animateHero(this.mesh, this.state, this.speed, performance.now() * 0.001);
    this._updateWebVisual();
    this._updateAimMarker(input, dt);

    if (!this.grounded) this.airTime += dt;
    else this.airTime = 0;
  }

  _updateFree(dt, input, wish) {
    const diving = !this.grounded && input.sprintHeld();
    if (diving) this.state = 'diving';
    else if (!this.grounded && this.state !== 'wallRun' && this.state !== 'wallCrawl') this.state = 'air';

    const accel = this.grounded ? GROUND_ACCEL : AIR_ACCEL;
    const maxSp = this.grounded
      ? input.sprintHeld()
        ? MAX_SPRINT
        : MAX_GROUND
      : 40;

    if (wish.lengthSq() > 0) {
      this.velocity.x += wish.x * accel * dt;
      this.velocity.z += wish.z * accel * dt;
    } else if (this.grounded) {
      this.velocity.x = damp(this.velocity.x, 0, 8, dt);
      this.velocity.z = damp(this.velocity.z, 0, 8, dt);
    }

    const hsp = Math.hypot(this.velocity.x, this.velocity.z);
    if (hsp > maxSp) {
      const s = maxSp / hsp;
      this.velocity.x *= s;
      this.velocity.z *= s;
    }

    // Gravity + dive
    let g = GRAVITY;
    if (diving) {
      g = GRAVITY * 1.85;
      this.velocity.x *= 1 - 0.4 * dt;
      this.velocity.z *= 1 - 0.4 * dt;
      this.velocity.y -= g * dt;
      if (this.velocity.y < -55) this.velocity.y = -55;
    } else {
      this.velocity.y -= g * dt;
      if (this.velocity.y < -42) this.velocity.y = -42;
    }

    if (input.jumpPressed() && this.grounded) {
      this.velocity.y = JUMP_V;
      this.grounded = false;
      this.state = 'air';
    }

    // Hold Space / SWING to attach when airborne
    if (input.jumpHeld() && !this.grounded) {
      if (this.aimAnchor) {
        this._attachWeb(this.aimAnchor);
      } else {
        this.missedAnchor = true;
      }
    }

    if (input.zipPressed() && this.zipAim) {
      this._startZip(this.zipAim);
    }

    this.position.addScaledVector(this.velocity, dt);
  }

  _attachWeb(anchor) {
    const wasActive = this.web.active;
    this.web.active = true;
    this.web.pivot = anchor.pivot.clone();
    this.web.visual = (anchor.visualPivot || anchor.pivot).clone();
    this.web.length = this.position.distanceTo(this.web.pivot);
    this.web.length = clamp(this.web.length, 8, WEB_MAX);
    this.web.softT = 0;
    this.state = 'swinging';
    this.web.line.visible = true;
    if (!wasActive) {
      this.justAttached = true;
      this.audio.swingAttach();
      this._addStyle(40, 'Swing');
    }
  }

  /**
   * Attach a web to an exact building hit from click raycast.
   * @returns {boolean}
   */
  attachWebAtPoint(hit, { maxRange = WEB_MAX } = {}) {
    if (!hit?.point) return false;
    const dist = this.position.distanceTo(hit.point);
    if (dist < 4 || dist > maxRange) return false;

    const point = hit.point.clone();
    // Physics pivot slightly inward from facade so the tether clears the wall
    const normal = hit.normal?.clone?.() || new THREE.Vector3(0, 0, 1);
    const pivot = point.clone().addScaledVector(normal, 0.35);
    pivot.y = Math.max(pivot.y, this.position.y + 4);

    this.grounded = false;
    if (this.velocity.y < 2) this.velocity.y = Math.max(this.velocity.y, 2);
    this._attachWeb({
      point,
      pivot,
      visualPivot: point,
      distance: dist,
      box: hit.box,
      normal,
    });
    this._flashClickMarker(point);
    return true;
  }

  _flashClickMarker(point) {
    if (!this.aimMarker) return;
    this.aimMarker.visible = true;
    this.aimMarker.position.copy(point);
    this.aimMarker.material.color.setHex(0x7dd3fc);
    this.aimMarker.scale.setScalar(1.35);
    this._clickMarkerT = 0.45;
  }

  _updateAimMarker(input, dt = 1 / 60) {
    if (!this.aimMarker) return;

    if (this._clickMarkerT > 0) {
      this._clickMarkerT = Math.max(0, this._clickMarkerT - dt);
      this.aimMarker.visible = true;
      const pulse = 1.1 + Math.sin(performance.now() * 0.02) * 0.2;
      this.aimMarker.scale.setScalar(pulse);
      if (this._clickMarkerT <= 0) {
        this.aimMarker.material.color.setHex(0x4ade80);
      }
      return;
    }

    const show =
      !!this.aimAnchor &&
      !this.web.active &&
      (input.jumpHeld() || !this.grounded);
    this.aimMarker.visible = show;
    if (show) {
      this.aimMarker.position.copy(this.aimAnchor.visualPivot || this.aimAnchor.point);
      const pulse = 0.9 + Math.sin(performance.now() * 0.012) * 0.15;
      this.aimMarker.scale.setScalar(pulse);
    }
  }

  _detachWeb(boost = true) {
    if (!this.web.active) return;
    if (boost) {
      // Release boost — stronger when going up / at bottom speed
      const toPivot = this.web.pivot.clone().sub(this.position).normalize();
      const tangential = this.velocity.clone().addScaledVector(toPivot, -this.velocity.dot(toPivot));
      const upFactor = clamp(-toPivot.y, 0, 1);
      const speedFactor = clamp(tangential.length() / 25, 0.4, 1.4);
      this.velocity.addScaledVector(this.forward, 6 * speedFactor);
      this.velocity.y += 4 + 8 * upFactor * speedFactor;
      this.audio.swingRelease();
      this._addStyle(Math.floor(60 * speedFactor), 'Release Boost');
    }
    this.web.active = false;
    this.web.line.visible = false;
    if (!this.grounded) this.state = 'air';
  }

  _updateSwing(dt, input, wish) {
    this.web.softT += dt;

    // Player can reel with W/S
    if (input.down('KeyW')) this.web.length = Math.max(6, this.web.length - 18 * dt);
    if (input.down('KeyS')) this.web.length = Math.min(WEB_MAX, this.web.length + 16 * dt);
    // Auto reel to keep clearance
    const desiredClear = Math.max(6, this.position.y * 0.15 + 5);
    if (this.web.pivot.y - this.web.length < desiredClear) {
      this.web.length = damp(this.web.length, this.web.pivot.y - desiredClear, 2.5, dt);
    }

    // Gravity
    this.velocity.y -= GRAVITY * dt;

    // Steering while swinging
    if (wish.lengthSq() > 0) {
      this.velocity.x += wish.x * 22 * dt;
      this.velocity.z += wish.z * 22 * dt;
    }

    // Pump: add tangential push in travel direction
    const toPivot = new THREE.Vector3().subVectors(this.web.pivot, this.position);
    const dist = toPivot.length() || 1;
    toPivot.multiplyScalar(1 / dist);
    const tangent = this.forward.clone().addScaledVector(toPivot, -this.forward.dot(toPivot)).normalize();
    this.velocity.addScaledVector(tangent, 10 * dt);

    this.position.addScaledVector(this.velocity, dt);

    // Soft spring catch then hard constraint
    const curDist = this.position.distanceTo(this.web.pivot);
    const soft = clamp(this.web.softT / 0.35, 0, 1);
    const targetLen = this.web.length;
    if (curDist > targetLen) {
      const n = new THREE.Vector3().subVectors(this.position, this.web.pivot).normalize();
      if (soft < 1) {
        // springy
        const stretch = curDist - targetLen;
        this.velocity.addScaledVector(n, -stretch * (12 + soft * 40) * dt);
        this.velocity.multiplyScalar(1 - (0.5 + soft * 1.5) * dt);
      }
      // project onto sphere
      this.position.copy(this.web.pivot).addScaledVector(n, targetLen);
      const vn = this.velocity.dot(n);
      if (vn > 0) this.velocity.addScaledVector(n, -vn);
    } else {
      // take in slack
      this.web.length = curDist;
    }

    // Face swing direction
    const horiz = this.velocity.clone().setY(0);
    if (horiz.lengthSq() > 1) {
      this.yaw = damp(this.yaw, Math.atan2(-horiz.x, -horiz.z), 6, dt);
    }

    if (!input.jumpHeld()) {
      this._detachWeb(true);
    }

    if (input.zipPressed() && this.zipAim) {
      this._detachWeb(false);
      this._startZip(this.zipAim);
    }
  }

  _updateWall(dt, input, wish) {
    const n = this.wallNormal || new THREE.Vector3(0, 0, 1);
    if (this.state === 'wallCrawl') {
      this.velocity.set(0, 0, 0);
      if (input.down('KeyW')) this.position.y += 8 * dt;
      if (input.down('KeyS')) this.position.y -= 8 * dt;
      const side = new THREE.Vector3(-n.z, 0, n.x);
      if (input.down('KeyA')) this.position.addScaledVector(side, -7 * dt);
      if (input.down('KeyD')) this.position.addScaledVector(side, 7 * dt);
      this.position.addScaledVector(n, 0.05);
      if (!input.jumpHeld()) {
        this.state = 'air';
        this.velocity.copy(n).multiplyScalar(6);
        this.velocity.y = 8;
      }
    } else {
      // wall run along wall
      const along = new THREE.Vector3(-n.z, 0, n.x);
      if (wish.dot(along) < 0) along.negate();
      this.velocity.x = damp(this.velocity.x, along.x * 16, 8, dt);
      this.velocity.z = damp(this.velocity.z, along.z * 16, 8, dt);
      this.velocity.y = damp(this.velocity.y, 2.5, 4, dt);
      this.position.addScaledVector(this.velocity, dt);
      this.position.addScaledVector(n, 0.08);
      if (input.jumpPressed()) {
        this.velocity.copy(n).multiplyScalar(14);
        this.velocity.y = 12;
        this.state = 'air';
        this._addStyle(100, 'Wall Jump');
      }
      if (input.jumpHeld()) {
        if (this.aimAnchor) this._attachWeb(this.aimAnchor);
        else this.missedAnchor = true;
      }
    }
  }

  _startZip(hit) {
    this.zip.active = true;
    this.zip.target = hit.point.clone();
    this.zip.t = 0;
    this.state = 'zip';
    this.audio.zip();
    this._addStyle(70, 'Web Zip');
  }

  _updateZip(dt) {
    this.zip.t += dt;
    const to = this.zip.target.clone().sub(this.position);
    const dist = to.length();
    if (dist < 1.5 || this.zip.t > 1.2) {
      this.zip.active = false;
      this.velocity.copy(to.normalize().multiplyScalar(18));
      this.velocity.y = Math.max(this.velocity.y, 6);
      this.state = 'air';
      return;
    }
    to.normalize();
    this.velocity.copy(to.multiplyScalar(ZIP_SPEED));
    this.position.addScaledVector(this.velocity, dt);
  }

  _updateWebVisual() {
    if (!this.web.active) return;
    const a = this.position.clone();
    a.y += 1.3;
    const b = this.web.visual || this.web.pivot;
    const positions = this.web.line.geometry.attributes.position;
    positions.setXYZ(0, a.x, a.y, a.z);
    positions.setXYZ(1, b.x, b.y, b.z);
    positions.needsUpdate = true;
    this.web.line.geometry.computeBoundingSphere();
  }

  _addStyle(pts, label) {
    this.combo += 1;
    this.comboTimer = 3.2;
    const total = Math.floor(pts * (1 + this.combo * 0.15));
    this.style += total;
    return { total, label };
  }

  // Test helpers
  forceAttachNearest() {
    const anchor = this.city.findSwingAnchor(this.position, this._camForward.lengthSq() ? this._camForward : this.forward, true, {
      generous: true,
      cameraYaw: this.yaw,
    });
    if (anchor) {
      this.grounded = false;
      this.position.y = Math.max(this.position.y, 18);
      this.velocity.set(0, -2, -12);
      this._attachWeb(anchor);
      return true;
    }
    return false;
  }
}
