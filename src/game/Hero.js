import * as THREE from 'three';

/** Stylized original web-hero built from primitives (no licensed IP assets). */
export function createHero() {
  const root = new THREE.Group();
  root.name = 'hero';

  const suit = new THREE.MeshStandardMaterial({
    color: 0xc41e3a,
    roughness: 0.42,
    metalness: 0.22,
  });
  const navy = new THREE.MeshStandardMaterial({
    color: 0x152a45,
    roughness: 0.38,
    metalness: 0.28,
  });
  const web = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.28,
    metalness: 0.18,
    emissive: 0x94a3b8,
    emissiveIntensity: 0.08,
  });
  const lens = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x7dd3fc,
    emissiveIntensity: 0.55,
    roughness: 0.18,
    metalness: 0.35,
  });
  const belt = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.5,
    metalness: 0.4,
  });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.58, 5, 10), suit);
  torso.position.y = 1.08;
  root.add(torso);

  const abs = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.36, 0.24), navy);
  abs.position.set(0, 0.96, 0.09);
  root.add(abs);

  // Subtle suit panel seams
  const seam = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.5, 0.02),
    web,
  );
  seam.position.set(0, 1.12, 0.28);
  root.add(seam);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 12), suit);
  head.position.y = 1.66;
  root.add(head);

  const leftLens = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), lens);
  leftLens.scale.set(1.55, 0.72, 0.48);
  leftLens.position.set(-0.085, 1.68, 0.175);
  root.add(leftLens);
  const rightLens = leftLens.clone();
  rightLens.position.x = 0.085;
  root.add(rightLens);

  // Web emblem (raised chest disc + spider-ish arms)
  const webChest = new THREE.Mesh(new THREE.CircleGeometry(0.13, 16), web);
  webChest.position.set(0, 1.18, 0.24);
  root.add(webChest);
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.16, 0.01), web);
    const a = (i / 4) * Math.PI * 2 + 0.4;
    arm.position.set(Math.cos(a) * 0.08, 1.18 + Math.sin(a) * 0.08, 0.245);
    arm.rotation.z = a;
    root.add(arm);
  }

  const waist = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 6, 14), belt);
  waist.rotation.x = Math.PI / 2;
  waist.position.y = 0.78;
  root.add(waist);

  const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.48, 4, 8), navy);
  legL.position.set(-0.145, 0.4, 0);
  root.add(legL);
  const legR = legL.clone();
  legR.position.x = 0.145;
  root.add(legR);

  const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.42, 4, 8), suit);
  armL.position.set(-0.42, 1.18, 0);
  armL.rotation.z = 0.28;
  root.add(armL);
  const armR = armL.clone();
  armR.position.x = 0.42;
  armR.rotation.z = -0.28;
  root.add(armR);

  // Web-shooter cuffs
  const cuffMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.35,
    metalness: 0.45,
  });
  const cuffL = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.022, 5, 10), cuffMat);
  cuffL.position.set(-0.42, 0.95, 0.02);
  cuffL.rotation.x = Math.PI / 2;
  root.add(cuffL);
  const cuffR = cuffL.clone();
  cuffR.position.x = 0.42;
  root.add(cuffR);

  root.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = false;
    }
  });

  root.userData.armL = armL;
  root.userData.armR = armR;
  root.userData.legL = legL;
  root.userData.legR = legR;

  return root;
}

export function animateHero(hero, state, speed, time) {
  const { armL, armR, legL, legR } = hero.userData;
  const swing = Math.sin(time * 10) * Math.min(speed / 12, 1);

  if (state === 'swinging') {
    armL.rotation.z = 1.1;
    armR.rotation.z = -1.1;
    armL.rotation.x = -0.8;
    armR.rotation.x = -0.8;
    legL.rotation.x = 0.5;
    legR.rotation.x = -0.3;
  } else if (state === 'wallRun' || state === 'wallCrawl') {
    armL.rotation.z = 0.9;
    armR.rotation.z = -0.9;
    legL.rotation.x = swing;
    legR.rotation.x = -swing;
  } else if (state === 'diving') {
    armL.rotation.z = 0.2;
    armR.rotation.z = -0.2;
    armL.rotation.x = Math.PI;
    armR.rotation.x = Math.PI;
    legL.rotation.x = 0.2;
    legR.rotation.x = 0.2;
  } else if (speed > 0.5) {
    armL.rotation.z = 0.25 + swing * 0.4;
    armR.rotation.z = -0.25 - swing * 0.4;
    armL.rotation.x = -swing;
    armR.rotation.x = swing;
    legL.rotation.x = swing * 1.2;
    legR.rotation.x = -swing * 1.2;
  } else {
    armL.rotation.set(0, 0, 0.25);
    armR.rotation.set(0, 0, -0.25);
    legL.rotation.set(0, 0, 0);
    legR.rotation.set(0, 0, 0);
  }
}
