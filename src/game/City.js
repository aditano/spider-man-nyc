import * as THREE from 'three';
import { hash2 } from './math.js';

export const CITY = {
  blockSize: 48,
  streetWidth: 14,
  avenueWidth: 22,
  chunks: 9,
  buildingsPerBlock: 4,
  maxHeight: 220,
  waterMargin: 2,
};

const BUILDING_COLORS = [
  0xb8c0cc, 0x9aa3b0, 0xc4b7a6, 0x8b949e, 0xd0d5db, 0xa89984, 0x7d8793, 0xc9c2b4,
];

export class City {
  constructor(scene, quality = 'medium') {
    this.scene = scene;
    this.quality = quality;
    this.group = new THREE.Group();
    this.group.name = 'city';
    scene.add(this.group);

    this.colliders = []; // AABB {minX,maxX,minY,maxY,minZ,maxZ,cx,cy,cz}
    this.loadedChunks = new Map();
    this.vehicles = [];
    this.pedestrians = [];
    this.landmarks = [];

    this._makeSharedGeos();
    this._makeGroundAndWater();
    this._makeSky();

    // Scratch vectors for findSwingAnchor (avoid per-frame allocs on touch)
    this._aimScratch = {
      origin: new THREE.Vector3(),
      forward: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      right: new THREE.Vector3(),
      ahead: new THREE.Vector3(),
      travel: new THREE.Vector3(),
      pivot: new THREE.Vector3(),
      up: new THREE.Vector3(0, 1, 0),
    };
  }

  _makeSharedGeos() {
    this.boxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.boxGeo.translate(0, 0.5, 0);
    this.carBodyGeo = new THREE.BoxGeometry(1.9, 0.7, 4.1);
    this.carCabinGeo = new THREE.BoxGeometry(1.6, 0.55, 2.1);
    this.carGeo = this.carBodyGeo; // dispose compatibility
    this.lightGeo = new THREE.BoxGeometry(0.28, 0.14, 0.12);
    this.pedGeo = new THREE.CapsuleGeometry(0.25, 0.7, 3, 6);
    this.windowTexture = this._makeWindowTexture();
  }

  _makeWindowTexture() {
    // Keep textures small for iOS memory pressure; add facade variation for polish.
    const size = this.quality === 'high' ? 64 : 32;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    // Stone / concrete base with subtle vertical banding
    const base = ctx.createLinearGradient(0, 0, size, 0);
    base.addColorStop(0, '#8f98a6');
    base.addColorStop(0.5, '#a8b0bc');
    base.addColorStop(1, '#929aa8');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);

    const step = size === 64 ? 8 : 4;
    for (let y = 1; y < size; y += step) {
      for (let x = 1; x < size; x += step) {
        const n = (x * 13 + y * 7) % 11;
        const lit = n > 5;
        const warm = n > 8;
        if (lit) {
          ctx.fillStyle = warm ? '#ffe6b0' : '#cfe3f8';
        } else {
          ctx.fillStyle = n < 2 ? '#1a222c' : '#2a3340';
        }
        const inset = Math.max(1, Math.floor(step * 0.15));
        ctx.fillRect(x + inset, y + inset, Math.max(2, step - inset * 2), Math.max(2, step - inset * 2));
      }
    }
    // Horizontal floor lines
    ctx.strokeStyle = 'rgba(40,48,58,0.35)';
    ctx.lineWidth = 1;
    for (let y = step; y < size; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.quality === 'high' ? 4 : 1;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  _makeSky() {
    this.hemi = new THREE.HemisphereLight(0xa8d4ff, 0x3a2f24, 0.92);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffe0b0, 1.45);
    this.sun.position.set(120, 220, 80);
    this.sun.castShadow = this.quality !== 'low';
    if (this.sun.castShadow) {
      this.sun.shadow.mapSize.set(1024, 1024);
      this.sun.shadow.camera.near = 10;
      this.sun.shadow.camera.far = 600;
      const s = 220;
      this.sun.shadow.camera.left = -s;
      this.sun.shadow.camera.right = s;
      this.sun.shadow.camera.top = s;
      this.sun.shadow.camera.bottom = -s;
      this.sun.shadow.bias = -0.00015;
    }
    this.scene.add(this.sun);

    // Soft fill so facades read at dusk without extra draw calls
    this.fill = new THREE.DirectionalLight(0x89b4e8, 0.28);
    this.fill.position.set(-80, 60, -40);
    this.scene.add(this.fill);

    this.scene.fog = new THREE.FogExp2(0x7aa3c4, 0.00105);
    this.scene.background = new THREE.Color(0x6eafd4);
  }

  _makeGroundAndWater() {
    const groundSize = CITY.chunks * CITY.blockSize * 2.4;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(groundSize, groundSize),
      new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.95, metalness: 0.05 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.group.add(ground);

    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x1d4e89,
      metalness: 0.6,
      roughness: 0.25,
      transparent: true,
      opacity: 0.92,
    });
    const ring = CITY.chunks * CITY.blockSize;
    const strips = [
      [0, -ring - 80, ring * 2.5, 160],
      [0, ring + 80, ring * 2.5, 160],
      [-ring - 80, 0, 160, ring * 2.5],
      [ring + 80, 0, 160, ring * 2.5],
    ];
    for (const [x, z, w, d] of strips) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), waterMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, -0.4, z);
      this.group.add(mesh);
    }
  }

  setQuality(quality) {
    this.quality = quality;
    this.sun.castShadow = quality !== 'low';
    if (this.sun.castShadow && this.sun.shadow?.mapSize) {
      const s = quality === 'high' ? 1024 : 512;
      this.sun.shadow.mapSize.set(s, s);
    }
    // Tighten fog on low for shorter perceived draw distance / fill cost
    if (this.scene?.fog) {
      this.scene.fog.density = quality === 'low' ? 0.0022 : quality === 'medium' ? 0.0014 : 0.00115;
    }
  }

  update(playerPos, dt, timeOfDay) {
    this._streamChunks(playerPos);
    this._updateTraffic(dt);
    this._updateDayNight(timeOfDay);
  }

  _chunkKey(cx, cz) {
    return `${cx},${cz}`;
  }

  _streamChunks(playerPos) {
    const bs = CITY.blockSize;
    const pcx = Math.floor(playerPos.x / bs);
    const pcz = Math.floor(playerPos.z / bs);
    const radius = this.quality === 'high' ? 3 : this.quality === 'medium' ? 2 : 1;
    const needed = new Set();

    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        if (Math.abs(cx) > CITY.chunks || Math.abs(cz) > CITY.chunks) continue;
        const key = this._chunkKey(cx, cz);
        needed.add(key);
        if (!this.loadedChunks.has(key)) {
          this.loadedChunks.set(key, this._buildChunk(cx, cz));
        }
      }
    }

    for (const [key, chunk] of this.loadedChunks) {
      if (!needed.has(key)) {
        this._disposeChunk(chunk);
        this.loadedChunks.delete(key);
      }
    }
  }

  _disposeChunk(chunk) {
    this.group.remove(chunk.root);
    const shared = new Set([
      this.boxGeo,
      this.carGeo,
      this.carBodyGeo,
      this.carCabinGeo,
      this.lightGeo,
      this.pedGeo,
    ]);
    chunk.root.traverse((obj) => {
      if (obj.geometry && !shared.has(obj.geometry)) {
        obj.geometry.dispose?.();
      }
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose?.());
        else obj.material.dispose?.();
      }
    });
    this.colliders = this.colliders.filter((c) => c.chunkKey !== chunk.key);
    this.vehicles = this.vehicles.filter((v) => v.chunkKey !== chunk.key);
    this.pedestrians = this.pedestrians.filter((p) => p.chunkKey !== chunk.key);
  }

  _buildChunk(cx, cz) {
    const key = this._chunkKey(cx, cz);
    const root = new THREE.Group();
    root.name = `chunk_${key}`;
    const bs = CITY.blockSize;
    const originX = cx * bs;
    const originZ = cz * bs;

    const isPark = cx === 0 && (cz === 1 || cz === 0);
    const isEmpire = cx === 1 && cz === -1;

    if (isPark) {
      this._buildPark(root, originX, originZ, key);
    } else if (isEmpire) {
      this._buildEmpire(root, originX, originZ, key);
    } else {
      this._buildBlockBuildings(root, originX, originZ, cx, cz, key);
    }

    this._buildRoads(root, originX, originZ);
    // Low quality (mobile default): skip cars/peds for GPU + CPU headroom
    if (this.quality === 'medium') {
      this._spawnTraffic(root, originX, originZ, key, { cars: 1, peds: 0 });
    } else if (this.quality === 'high') {
      this._spawnTraffic(root, originX, originZ, key, { cars: 1, peds: 3 });
    }

    this.group.add(root);
    return { key, root, cx, cz };
  }

  _buildPark(root, ox, oz, key) {
    const park = new THREE.Mesh(
      new THREE.BoxGeometry(CITY.blockSize - CITY.streetWidth, 1.2, CITY.blockSize - CITY.streetWidth),
      new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.9 }),
    );
    park.position.set(ox, 0.1, oz);
    park.receiveShadow = true;
    root.add(park);

    for (let i = 0; i < 12; i++) {
      const t = hash2(ox + i, oz + 3);
      const tree = new THREE.Mesh(
        new THREE.ConeGeometry(1.4 + t, 5 + t * 3, 6),
        new THREE.MeshStandardMaterial({ color: 0x1b4332, roughness: 0.85 }),
      );
      tree.position.set(ox + (t - 0.5) * 28, 2.5, oz + (hash2(oz, i) - 0.5) * 28);
      root.add(tree);
    }

    // Soft park border colliders (low walls)
    this.colliders.push({
      minX: ox - 18,
      maxX: ox + 18,
      minY: 0,
      maxY: 1.5,
      minZ: oz - 18,
      maxZ: oz + 18,
      cx: ox,
      cy: 0.75,
      cz: oz,
      chunkKey: key,
      park: true,
    });
  }

  _buildEmpire(root, ox, oz, key) {
    const h = 260;
    const mat = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.55, metalness: 0.2 });
    const tower = new THREE.Mesh(this.boxGeo, mat);
    tower.scale.set(18, h, 18);
    tower.position.set(ox, 0, oz);
    tower.castShadow = true;
    tower.receiveShadow = true;
    root.add(tower);

    const spire = new THREE.Mesh(
      new THREE.ConeGeometry(2.2, 40, 8),
      new THREE.MeshStandardMaterial({ color: 0xe7e5e4, metalness: 0.5, roughness: 0.3 }),
    );
    spire.position.set(ox, h + 20, oz);
    root.add(spire);

    this.colliders.push({
      minX: ox - 9,
      maxX: ox + 9,
      minY: 0,
      maxY: h,
      minZ: oz - 9,
      maxZ: oz + 9,
      cx: ox,
      cy: h / 2,
      cz: oz,
      chunkKey: key,
      landmark: true,
    });
    this.landmarks.push({ x: ox, z: oz, name: 'Sky Needle' });
  }

  _buildBlockBuildings(root, ox, oz, cx, cz, key) {
    const mats = BUILDING_COLORS.map((c) => {
      const mat = new THREE.MeshStandardMaterial({
        color: c,
        roughness: 0.68,
        metalness: 0.12,
        map: this.windowTexture.clone(),
      });
      mat.map.repeat.set(2.4, 7);
      mat.map.needsUpdate = true;
      return mat;
    });

    const footprints = [
      [-12, -12],
      [12, -12],
      [-12, 12],
      [12, 12],
    ];

    const instances = [];
    for (let i = 0; i < footprints.length; i++) {
      const [fx, fz] = footprints[i];
      const hSeed = hash2(cx * 17 + i, cz * 31 + i);
      let height = 18 + Math.pow(hSeed, 0.7) * CITY.maxHeight;
      if (Math.abs(cx) + Math.abs(cz) < 2) height *= 1.25;
      if (Math.abs(cx) > 5 || Math.abs(cz) > 5) height *= 0.65;
      height = Math.max(12, height);

      const w = 10 + hash2(i + cx, cz) * 8;
      const d = 10 + hash2(cz, i + cx) * 8;
      const x = ox + fx + (hash2(fx, cz) - 0.5) * 4;
      const z = oz + fz + (hash2(fz, cx) - 0.5) * 4;

      instances.push({ x, z, w, d, height, mat: mats[i % mats.length], seed: hSeed });

      this.colliders.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minY: 0,
        maxY: height,
        minZ: z - d / 2,
        maxZ: z + d / 2,
        cx: x,
        cy: height / 2,
        cz: z,
        chunkKey: key,
      });
    }

    // Merge into InstancedMesh per material for perf
    const byMat = new Map();
    for (const b of instances) {
      if (!byMat.has(b.mat)) byMat.set(b.mat, []);
      byMat.get(b.mat).push(b);
    }

    const dummy = new THREE.Object3D();
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x3d4550,
      roughness: 0.9,
      metalness: 0.15,
    });
    const acMat = new THREE.MeshStandardMaterial({
      color: 0x6b7280,
      roughness: 0.55,
      metalness: 0.35,
    });

    for (const [mat, list] of byMat) {
      const mesh = new THREE.InstancedMesh(this.boxGeo, mat, list.length);
      mesh.castShadow = this.quality !== 'low';
      mesh.receiveShadow = true;
      mesh.userData.isBuilding = true;
      list.forEach((b, i) => {
        dummy.position.set(b.x, 0, b.z);
        dummy.scale.set(b.w, b.height, b.d);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      root.add(mesh);

      // Rooftop ledge + AC units (cheap boxes, medium/high only)
      if (this.quality !== 'low') {
        const roofs = new THREE.InstancedMesh(this.boxGeo, roofMat, list.length);
        list.forEach((b, i) => {
          dummy.position.set(b.x, b.height, b.z);
          dummy.scale.set(b.w * 1.04, 0.55, b.d * 1.04);
          dummy.updateMatrix();
          roofs.setMatrixAt(i, dummy.matrix);
        });
        roofs.instanceMatrix.needsUpdate = true;
        root.add(roofs);

        const ac = new THREE.InstancedMesh(this.boxGeo, acMat, list.length);
        list.forEach((b, i) => {
          const ox2 = (b.seed - 0.5) * b.w * 0.35;
          dummy.position.set(b.x + ox2, b.height + 1.1, b.z);
          dummy.scale.set(1.6 + b.seed, 1.2, 1.4);
          dummy.updateMatrix();
          ac.setMatrixAt(i, dummy.matrix);
        });
        ac.instanceMatrix.needsUpdate = true;
        root.add(ac);
      }

      // Window emissive volume for night feel
      if (this.quality === 'high') {
        const winMat = new THREE.MeshStandardMaterial({
          color: 0x223344,
          emissive: 0xffc14d,
          emissiveIntensity: 0.22,
          roughness: 0.4,
        });
        const windows = new THREE.InstancedMesh(this.boxGeo, winMat, list.length);
        list.forEach((b, i) => {
          dummy.position.set(b.x, 0, b.z);
          dummy.scale.set(b.w * 0.92, b.height * 0.92, b.d * 0.92);
          dummy.updateMatrix();
          windows.setMatrixAt(i, dummy.matrix);
        });
        windows.instanceMatrix.needsUpdate = true;
        root.add(windows);
      }
    }
  }

  _buildRoads(root, ox, oz) {
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.95 });
    const avenue = new THREE.Mesh(
      new THREE.PlaneGeometry(CITY.avenueWidth * 0.85, CITY.blockSize),
      roadMat,
    );
    avenue.rotation.x = -Math.PI / 2;
    avenue.position.set(ox, 0.05, oz);
    root.add(avenue);

    const street = new THREE.Mesh(
      new THREE.PlaneGeometry(CITY.blockSize, CITY.streetWidth * 0.85),
      roadMat,
    );
    street.rotation.x = -Math.PI / 2;
    street.position.set(ox, 0.06, oz);
    root.add(street);
  }

  _spawnTraffic(root, ox, oz, key, { cars = 1, peds = 0 } = {}) {
    if (cars > 0) {
      const hue = hash2(ox, oz);
      const carMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color().setHSL(hue, 0.58, 0.42),
        roughness: 0.32,
        metalness: 0.45,
      });
      const cabinMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.25,
        metalness: 0.55,
        transparent: true,
        opacity: 0.92,
      });
      const headMat = new THREE.MeshStandardMaterial({
        color: 0xfff7d6,
        emissive: 0xffe08a,
        emissiveIntensity: 0.65,
        roughness: 0.4,
      });
      const tailMat = new THREE.MeshStandardMaterial({
        color: 0x7f1d1d,
        emissive: 0xef4444,
        emissiveIntensity: 0.55,
        roughness: 0.45,
      });

      const car = new THREE.Group();
      const body = new THREE.Mesh(this.carBodyGeo, carMat);
      body.position.y = 0.45;
      car.add(body);
      const cabin = new THREE.Mesh(this.carCabinGeo, cabinMat);
      cabin.position.set(0, 0.95, -0.15);
      car.add(cabin);
      const hl = new THREE.Mesh(this.lightGeo, headMat);
      hl.position.set(-0.55, 0.4, 2.05);
      car.add(hl);
      const hr = hl.clone();
      hr.position.x = 0.55;
      car.add(hr);
      const tl = new THREE.Mesh(this.lightGeo, tailMat);
      tl.position.set(-0.55, 0.4, -2.05);
      car.add(tl);
      const tr = tl.clone();
      tr.position.x = 0.55;
      car.add(tr);

      car.position.set(ox + CITY.avenueWidth * 0.2, 0, oz - CITY.blockSize * 0.4);
      car.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = this.quality !== 'low';
          o.receiveShadow = true;
        }
      });
      root.add(car);
      this.vehicles.push({
        mesh: car,
        chunkKey: key,
        axis: 'z',
        speed: 12 + hash2(oz, ox) * 10,
        base: ox + CITY.avenueWidth * 0.2,
        z0: oz,
      });
    }

    if (peds > 0) {
      const pedMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.8 });
      for (let i = 0; i < peds; i++) {
        const ped = new THREE.Mesh(this.pedGeo, pedMat);
        ped.position.set(ox - 16 + i * 4, 0.85, oz + 16);
        root.add(ped);
        this.pedestrians.push({
          mesh: ped,
          chunkKey: key,
          phase: hash2(i, oz) * Math.PI * 2,
          origin: ped.position.clone(),
        });
      }
    }
  }

  _updateTraffic(dt) {
    for (const v of this.vehicles) {
      v.mesh.position.z += v.speed * dt;
      if (v.mesh.position.z > v.z0 + CITY.blockSize * 0.45) {
        v.mesh.position.z = v.z0 - CITY.blockSize * 0.45;
      }
    }
    for (const p of this.pedestrians) {
      p.mesh.position.x = p.origin.x + Math.sin(performance.now() * 0.001 + p.phase) * 3;
    }
  }

  _updateDayNight(t) {
    // t in [0,1) full day cycle
    const sunAngle = t * Math.PI * 2;
    this.sun.position.set(Math.cos(sunAngle) * 200, Math.sin(sunAngle) * 220 + 40, Math.sin(sunAngle * 0.5) * 120);
    const day = Math.max(0, Math.sin(sunAngle));
    this.sun.intensity = 0.32 + day * 1.35;
    this.sun.color.setHSL(0.09, 0.4, 0.52 + day * 0.38);
    if (this.hemi) this.hemi.intensity = 0.45 + day * 0.55;
    if (this.fill) this.fill.intensity = 0.12 + (1 - day) * 0.22;
    // Cooler blue haze by day, warmer dusk/night fog
    const fogCol = new THREE.Color().setHSL(0.58 - (1 - day) * 0.08, 0.32 + (1 - day) * 0.1, 0.22 + day * 0.42);
    this.scene.fog.color.copy(fogCol);
    this.scene.background.copy(fogCol);
  }

  /** Raycast against building AABBs. Returns hit point or null. */
  raycastBuildings(origin, dir, maxDist = 80) {
    let best = null;
    let bestT = maxDist;

    for (const box of this.colliders) {
      if (box.park) continue;
      const t = rayAABB(origin, dir, box);
      if (t != null && t > 1.5 && t < bestT) {
        bestT = t;
        const px = origin.x + dir.x * t;
        const py = origin.y + dir.y * t;
        const pz = origin.z + dir.z * t;
        best = {
          point: new THREE.Vector3(px, py, pz),
          distance: t,
          box,
          normal: aabbNormal(box, px, py, pz),
        };
      }
    }
    return best;
  }

  /**
   * Find best swing anchor with auto-aim fan.
   * opts: { cameraYaw, cameraPitch, generous } — mobile uses camera + wider cone.
   */
  findSwingAnchor(pos, forward, preferUp = true, opts = {}) {
    const generous = !!opts.generous;
    const candidates = [];
    const yawOffsets = generous
      ? [0, 0.2, -0.2, 0.45, -0.45, 0.75, -0.75, 1.1, -1.1, 1.45, -1.45]
      : [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.1, -1.1];
    const pitchOffsets = generous
      ? preferUp
        ? [0.2, 0.35, 0.5, 0.65, 0.85, 1.05, 0.1, 0.45, 0.75]
        : [0.1, 0.25, 0.4, 0.55, 0.7, 0.05]
      : preferUp
        ? [0.35, 0.55, 0.2, 0.75, 0.1, 0.9, 0.45]
        : [0.15, 0.35, 0.55, 0.05, 0.7];

    const s = this._aimScratch;
    const origin = s.origin.copy(pos);
    origin.y += 1.2;

    // Prefer camera-facing aim when provided (mobile has no mouse aim)
    const aimFwd = s.forward;
    if (typeof opts.cameraYaw === 'number') {
      aimFwd.set(-Math.sin(opts.cameraYaw), 0, -Math.cos(opts.cameraYaw));
    } else {
      aimFwd.copy(forward).setY(0);
      if (aimFwd.lengthSq() < 1e-6) aimFwd.set(0, 0, -1);
      else aimFwd.normalize();
    }

    // Bias pitch fan toward camera look-down on phones
    const pitchBias =
      typeof opts.cameraPitch === 'number' ? Math.min(Math.max(opts.cameraPitch - 0.28, -0.2), 0.45) : 0;
    const maxDist = generous ? 125 : 95;

    for (const yaw of yawOffsets) {
      for (const pitch of pitchOffsets) {
        const dir = s.dir.copy(aimFwd);
        dir.applyAxisAngle(s.up, yaw);
        const right = s.right.crossVectors(dir, s.up);
        if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
        else right.normalize();
        dir.applyAxisAngle(right, -(pitch + pitchBias));
        dir.normalize();
        const hit = this.raycastBuildings(origin, dir, maxDist);
        if (!hit) continue;
        if (hit.point.y < pos.y - (generous ? 14 : 8)) continue;
        if (hit.point.y < (generous ? 5 : 8)) continue;

        const ahead = s.ahead.copy(hit.point).sub(pos);
        ahead.y = 0;
        const flatLen = ahead.length();
        const forwardDot = flatLen > 1e-4 ? ahead.normalize().dot(aimFwd) : 0;
        const heightBonus = Math.min(hit.point.y - pos.y, 50) * (generous ? 0.55 : 0.4);
        const idealDist = generous ? 42 : 35;
        const distScore = 45 - Math.abs(hit.distance - idealDist);
        const score = forwardDot * (generous ? 32 : 25) + heightBonus + distScore - Math.abs(yaw) * (generous ? 2.5 : 4);
        candidates.push({ ...hit, score, visualPivot: hit.point.clone() });
      }
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];

    // Physics pivot pulled toward travel line so swing stays useful
    const travel = s.travel.copy(aimFwd).setY(0);
    if (travel.lengthSq() < 1e-6) travel.set(0, 0, -1);
    else travel.normalize();
    const pivot = s.pivot.set(pos.x, best.point.y, pos.z).addScaledVector(travel, 8);
    pivot.lerp(best.point, 0.45);
    pivot.y = Math.max(pivot.y, pos.y + 6);
    best.pivot = pivot.clone();
    return best;
  }

  findZipTarget(pos, forward) {
    const origin = pos.clone();
    origin.y += 1.4;
    const pitches = [0.15, 0.35, 0.55, 0.05, 0.7, -0.05];
    let best = null;
    for (const pitch of pitches) {
      const dir = forward.clone().normalize();
      const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
      if (right.lengthSq() < 0.01) right.set(1, 0, 0);
      dir.applyAxisAngle(right, -pitch).normalize();
      const hit = this.raycastBuildings(origin, dir, 70);
      if (!hit) continue;
      if (!best || hit.distance < best.distance) best = hit;
    }
    return best;
  }

  resolveCollisions(pos, radius = 0.55) {
    let grounded = false;
    let wallNormal = null;
    let onLedge = false;

    if (pos.y < radius) {
      pos.y = radius;
      grounded = true;
    }

    for (const box of this.colliders) {
      if (box.park) continue;
      const expanded = {
        minX: box.minX - radius,
        maxX: box.maxX + radius,
        minY: box.minY,
        maxY: box.maxY + radius,
        minZ: box.minZ - radius,
        maxZ: box.maxZ + radius,
      };
      if (
        pos.x > expanded.minX &&
        pos.x < expanded.maxX &&
        pos.y > expanded.minY &&
        pos.y < expanded.maxY &&
        pos.z > expanded.minZ &&
        pos.z < expanded.maxZ
      ) {
        const dxL = pos.x - expanded.minX;
        const dxR = expanded.maxX - pos.x;
        const dyB = pos.y - expanded.minY;
        const dyT = expanded.maxY - pos.y;
        const dzL = pos.z - expanded.minZ;
        const dzR = expanded.maxZ - pos.z;
        const m = Math.min(dxL, dxR, dyB, dyT, dzL, dzR);

        if (m === dyT) {
          pos.y = expanded.maxY;
          grounded = true;
          // Ledge if near edge horizontally
          const edgeX = Math.min(pos.x - box.minX, box.maxX - pos.x);
          const edgeZ = Math.min(pos.z - box.minZ, box.maxZ - pos.z);
          onLedge = Math.min(edgeX, edgeZ) < 2.5;
        } else if (m === dyB) {
          pos.y = expanded.minY;
        } else if (m === dxL) {
          pos.x = expanded.minX;
          wallNormal = new THREE.Vector3(-1, 0, 0);
        } else if (m === dxR) {
          pos.x = expanded.maxX;
          wallNormal = new THREE.Vector3(1, 0, 0);
        } else if (m === dzL) {
          pos.z = expanded.minZ;
          wallNormal = new THREE.Vector3(0, 0, -1);
        } else {
          pos.z = expanded.maxZ;
          wallNormal = new THREE.Vector3(0, 0, 1);
        }
      }
    }

    return { grounded, wallNormal, onLedge };
  }

  drawMinimap(ctx, player, size = 140) {
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0b1524';
    ctx.fillRect(0, 0, size, size);

    const scale = 0.22;
    const cx = size / 2;
    const cy = size / 2;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-player.yaw + Math.PI);

    for (const box of this.colliders) {
      if (box.park) {
        ctx.fillStyle = '#2d6a4f';
      } else if (box.landmark) {
        ctx.fillStyle = '#e85d04';
      } else {
        ctx.fillStyle = '#5b6575';
      }
      const x = (box.cx - player.position.x) * scale;
      const z = (box.cz - player.position.z) * scale;
      const w = (box.maxX - box.minX) * scale;
      const d = (box.maxZ - box.minZ) * scale;
      if (Math.abs(x) > size && Math.abs(z) > size) continue;
      ctx.fillRect(x - w / 2, z - d / 2, w, d);
    }

    ctx.restore();

    ctx.fillStyle = '#ff4d6d';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx + 5, cy + 5);
    ctx.lineTo(cx - 5, cy + 5);
    ctx.closePath();
    ctx.fill();
  }
}

function rayAABB(origin, dir, box) {
  let tmin = 0;
  let tmax = Infinity;
  const axes = [
    ['x', 'minX', 'maxX'],
    ['y', 'minY', 'maxY'],
    ['z', 'minZ', 'maxZ'],
  ];
  for (const [axis, minK, maxK] of axes) {
    const o = origin[axis];
    const d = dir[axis];
    if (Math.abs(d) < 1e-8) {
      if (o < box[minK] || o > box[maxK]) return null;
      continue;
    }
    let t1 = (box[minK] - o) / d;
    let t2 = (box[maxK] - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmin >= 0 ? tmin : tmax >= 0 ? tmax : null;
}

function aabbNormal(box, x, y, z) {
  const dx = Math.min(Math.abs(x - box.minX), Math.abs(x - box.maxX));
  const dy = Math.min(Math.abs(y - box.minY), Math.abs(y - box.maxY));
  const dz = Math.min(Math.abs(z - box.minZ), Math.abs(z - box.maxZ));
  if (dx <= dy && dx <= dz) return new THREE.Vector3(x < box.cx ? -1 : 1, 0, 0);
  if (dz <= dy) return new THREE.Vector3(0, 0, z < box.cz ? -1 : 1);
  return new THREE.Vector3(0, y < box.cy ? -1 : 1);
}
