import * as THREE from 'three';
import { hash2 } from './math.js';

export class Collectibles {
  constructor(scene, city) {
    this.scene = scene;
    this.city = city;
    this.bags = [];
    this.rings = [];
    this.group = new THREE.Group();
    scene.add(this.group);
    this._spawnBags();
    this._spawnRace();
  }

  _spawnBags() {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.55,
      roughness: 0.35,
    });
    const geo = new THREE.BoxGeometry(1.2, 0.9, 0.7);

    const spots = [
      [20, 35],
      [-30, 40],
      [60, -20],
      [-50, -60],
      [90, 30],
      [-80, 70],
      [40, 100],
      [-20, -110],
      [120, -40],
      [-100, 20],
      [15, -50],
      [-60, 10],
    ];

    spots.forEach(([x, z], i) => {
      const y = 12 + hash2(x, z) * 40;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      this.group.add(mesh);
      this.bags.push({ mesh, taken: false, id: i });
    });
  }

  _spawnRace() {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
    });
    const path = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      path.push(new THREE.Vector3(Math.cos(a) * 70, 28 + (i % 3) * 8, Math.sin(a) * 70));
    }
    path.forEach((p, i) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(4, 0.35, 8, 24), mat);
      ring.position.copy(p);
      ring.lookAt(path[(i + 1) % path.length]);
      this.group.add(ring);
      this.rings.push({ mesh: ring, index: i, hit: false });
    });
    this.raceNext = 0;
    this.raceActive = false;
    this.raceTime = 0;
  }

  update(dt, player, audio, toast) {
    for (const bag of this.bags) {
      if (bag.taken) continue;
      bag.mesh.rotation.y += dt * 2;
      bag.mesh.position.y += Math.sin(performance.now() * 0.003 + bag.id) * 0.01;
      if (bag.mesh.position.distanceTo(player.position) < 3.2) {
        bag.taken = true;
        bag.mesh.visible = false;
        player.bags += 1;
        player.style += 250;
        audio.collect();
        toast(`Backpack ${player.bags}/12`);
      }
    }

    // Ring race
    if (!this.raceActive && player.position.distanceTo(this.rings[0].mesh.position) < 10) {
      this.raceActive = true;
      this.raceTime = 0;
      this.raceNext = 0;
      this.rings.forEach((r) => {
        r.hit = false;
        r.mesh.material.color.set(0x38bdf8);
      });
      toast('Ring Race!');
    }

    if (this.raceActive) {
      this.raceTime += dt;
      const ring = this.rings[this.raceNext];
      ring.mesh.rotation.z += dt * 3;
      if (player.position.distanceTo(ring.mesh.position) < 5) {
        ring.hit = true;
        ring.mesh.material.color.set(0x4ade80);
        this.raceNext += 1;
        player.style += 150;
        audio.collect();
        if (this.raceNext >= this.rings.length) {
          this.raceActive = false;
          const bonus = Math.max(100, Math.floor(4000 - this.raceTime * 200));
          player.style += bonus;
          toast(`Race Clear +${bonus}`);
        } else {
          toast(`Ring ${this.raceNext}/${this.rings.length}`);
        }
      }
      if (this.raceTime > 90) {
        this.raceActive = false;
        toast('Race Failed');
      }
    }
  }
}
