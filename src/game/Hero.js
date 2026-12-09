import * as THREE from 'three';

/** Stylized original web-hero built from primitives (no licensed IP assets). */
export function createHero() {
  const root = new THREE.Group();
  root.name = 'hero';

  const suit = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.55,
    metalness: 0.15,
  });
  const navy = new THREE.MeshStandardMaterial({
    color: 0x1e3a5f,
    roughness: 0.5,
    metalness: 0.2,
  });
  const web = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.4,
    metalness: 0.1,
  });
  const lens = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x88c0ff,
    emissiveIntensity: 0.35,
    roughness: 0.3,
  });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.55, 4, 8), suit);
  torso.position.y = 1.05;
  root.add(torso);

  const abs = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.35, 0.22), navy);
  abs.position.set(0, 0.95, 0.08);
  root.add(abs);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), suit);
  head.position.y = 1.62;
  root.add(head);

  const leftLens = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), lens);
  leftLens.scale.set(1.4, 0.7, 0.5);
  leftLens.position.set(-0.08, 1.64, 0.16);
  root.add(leftLens);
  const rightLens = leftLens.clone();
  rightLens.position.x = 0.08;
  root.add(rightLens);

  const webChest = new THREE.Mesh(new THREE.CircleGeometry(0.12, 12), web);
  webChest.position.set(0, 1.15, 0.22);
  root.add(webChest);

  const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.45, 4, 6), navy);
  legL.position.set(-0.14, 0.4, 0);
  root.add(legL);
  const legR = legL.clone();
  legR.position.x = 0.14;
  root.add(legR);

  const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.4, 4, 6), suit);
  armL.position.set(-0.4, 1.15, 0);
  armL.rotation.z = 0.25;
  root.add(armL);
  const armR = armL.clone();
  armR.position.x = 0.4;
  armR.rotation.z = -0.25;
  root.add(armR);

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
