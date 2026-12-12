import * as THREE from 'three';
import { clamp, damp } from './math.js';
import {
  computeChaseHeading,
  springYaw,
  computeLookOffsetDecay,
  computeSwingCameraFeel,
  shortestAngleDelta,
} from './chaseCamera.js';

/**
 * Spider-Man 2 (PS2) style over-the-shoulder chase cam:
 * locked behind facing/travel, spring-damped, with temporary look offset.
 */
export class CameraRig {
  constructor(camera, player) {
    this.camera = camera;
    this.player = player;
    this.yaw = player.yaw;
    this.pitch = 0.28;
    this.distance = 9;
    this.fovBase = 60;
    this.fov = 60;
    this.shake = 0;
    /** Manual look yaw offset that recenters behind forward heading. */
    this.lookYawOffset = 0;
    this.lookPitchOffset = 0;
    this._lookIdleT = 0;
  }

  update(dt, lookDelta, autoFollow = true) {
    const p = this.player;
    const hasManualLook = Math.abs(lookDelta.yaw) > 0.0008 || Math.abs(lookDelta.pitch) > 0.0008;

    // Manual look contributes a temporary offset (not permanent decoupling)
    if (hasManualLook) {
      const yawStep = lookDelta.yaw * (Math.abs(lookDelta.yaw) > 0.5 ? dt * 2.2 : 1);
      const pitchStep = lookDelta.pitch * (Math.abs(lookDelta.pitch) > 0.5 ? dt * 2.2 : 1);
      this.lookYawOffset = clamp(this.lookYawOffset + yawStep, -1.15, 1.15);
      this.lookPitchOffset = clamp(this.lookPitchOffset + pitchStep, -0.55, 0.65);
      this._lookIdleT = 0;
    } else {
      this._lookIdleT += dt;
    }

    const chaseHeading = computeChaseHeading({
      playerYaw: p.yaw,
      velocityX: p.velocity.x,
      velocityZ: p.velocity.z,
      state: p.state,
      horizontalSpeed: p.horizontalSpeed,
    });

    // Base yaw springs toward chase heading; look offset rides on top
    const followLambda =
      p.state === 'swinging' ? 5.5 : p.state === 'diving' ? 4.2 : p.horizontalSpeed > 4 ? 3.6 : 2.4;
    if (autoFollow) {
      this.yaw = springYaw(this.yaw, chaseHeading, dt, { lambda: followLambda });
    }

    // After a short idle, gently recenter look offsets behind forward
    if (autoFollow && this._lookIdleT > 0.18) {
      const settle = p.state === 'swinging' ? 3.4 : 2.4;
      this.lookYawOffset = computeLookOffsetDecay(this.lookYawOffset, dt, settle);
      this.lookPitchOffset = computeLookOffsetDecay(this.lookPitchOffset, dt, settle * 0.9);
    }

    const basePitch =
      p.state === 'diving' ? 0.55 : p.state === 'swinging' ? 0.22 : 0.28;
    const targetPitch = clamp(basePitch + this.lookPitchOffset, -0.12, 1.12);
    this.pitch = damp(this.pitch, targetPitch, hasManualLook ? 14 : 3.2, dt);

    const feel = computeSwingCameraFeel({
      speed: p.speed,
      state: p.state,
      baseDistance: this.distance,
      baseFov: this.fovBase,
    });
    this.fov = damp(this.fov, feel.fov, 6, dt);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();

    const viewYaw = this.yaw + this.lookYawOffset;
    const dist = feel.distance;
    const offset = new THREE.Vector3(
      Math.sin(viewYaw) * Math.cos(this.pitch) * dist,
      Math.sin(this.pitch) * dist + 2.2,
      Math.cos(viewYaw) * Math.cos(this.pitch) * dist,
    );

    const target = p.position.clone().add(new THREE.Vector3(0, 1.4, 0));
    const desired = target.clone().add(offset);
    // Slightly softer follow on Mac-friendly frame pacing
    const posLambda = p.state === 'swinging' ? 10 : 8;
    this.camera.position.lerp(desired, 1 - Math.exp(-posLambda * dt));
    this.camera.lookAt(target);

    if (p.state === 'swinging') {
      const side = Math.sin(performance.now() * 0.002) * 0.02;
      this.camera.rotateZ(side);
    }

    // Expose blended yaw for movement (chase lock + small look offset)
    const moveYaw = this.yaw + this.lookYawOffset * 0.35;

    return {
      yaw: moveYaw,
      viewYaw,
      chaseHeading,
      headingError: Math.abs(shortestAngleDelta(this.yaw, chaseHeading)),
      speedLines: clamp((p.speed - 18) / 35, 0, 1) + (p.state === 'diving' ? 0.35 : 0),
    };
  }
}
