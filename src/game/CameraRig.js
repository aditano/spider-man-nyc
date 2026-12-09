import * as THREE from 'three';
import { clamp, damp } from './math.js';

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
  }

  update(dt, lookDelta, autoFollow = true) {
    const p = this.player;

    this.yaw += lookDelta.yaw * (lookDelta.yaw && Math.abs(lookDelta.yaw) > 0.5 ? dt * 2.2 : 1);
    this.pitch = clamp(this.pitch + lookDelta.pitch * (Math.abs(lookDelta.pitch) > 0.5 ? dt * 2.2 : 1), -0.15, 1.15);

    // Auto-follow when no manual look and moving
    if (autoFollow && Math.abs(lookDelta.yaw) < 0.001 && Math.abs(lookDelta.pitch) < 0.001) {
      if (p.horizontalSpeed > 2 || p.state === 'swinging') {
        this.yaw = damp(this.yaw, p.yaw, 2.4, dt);
      }
      if (p.state === 'diving') this.pitch = damp(this.pitch, 0.55, 3, dt);
      else if (p.state === 'swinging') this.pitch = damp(this.pitch, 0.22, 2, dt);
      else this.pitch = damp(this.pitch, 0.28, 1.5, dt);
    }

    const speed = p.speed;
    const targetFov = this.fovBase + clamp(speed - 12, 0, 40) * 0.55 + (p.state === 'diving' ? 12 : 0);
    this.fov = damp(this.fov, targetFov, 6, dt);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();

    const dist = this.distance + (p.state === 'diving' ? -1.5 : 0);
    const offset = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch) * dist,
      Math.sin(this.pitch) * dist + 2.2,
      Math.cos(this.yaw) * Math.cos(this.pitch) * dist,
    );

    const target = p.position.clone().add(new THREE.Vector3(0, 1.4, 0));
    const desired = target.clone().add(offset);
    this.camera.position.lerp(desired, 1 - Math.exp(-8 * dt));
    this.camera.lookAt(target);

    // slight roll when swinging
    if (p.state === 'swinging') {
      const side = Math.sin(performance.now() * 0.002) * 0.02;
      this.camera.rotateZ(side);
    }

    return {
      yaw: this.yaw,
      speedLines: clamp((speed - 18) / 35, 0, 1) + (p.state === 'diving' ? 0.35 : 0),
    };
  }
}
