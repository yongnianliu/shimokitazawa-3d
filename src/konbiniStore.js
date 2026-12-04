import * as THREE from 'three';

/* =========================================================
 *  AAA Photorealistic Enterable Konbini Loader (assets/konbini.glb)
 *  + Cycles M4 Metal Baked GI Lightmap (assets/konbini_gi.webp)
 *  + Animated Photorealistic Renderpeople Clerk (assets/clerk.glb)
 * ========================================================= */

export const KONBINI_ITEMS = [
  { id: 'onigiri',  icon: '🍙', name: '金枪鱼蛋黄酱饭团', jp: 'ツナマヨおにぎり', price: 150, prop: 'onigiri',  reply: 'おにぎりですね！海苔パリパリでおいしいですよ。' },
  { id: 'coffee',   icon: '☕', name: '现磨热拿铁',       jp: '淹れたてカフェラテ', price: 180, prop: 'coffee',   reply: 'ホットカフェラテですね！お熱いのでお気をつけください。' },
  { id: 'tea',      icon: '🍵', name: '冰镇伊右卫门绿茶', jp: '冷たい緑茶 500ml',   price: 140, prop: 'drink',    reply: '冷たいお茶ですね、ありがとうございます！' },
  { id: 'karaage',  icon: '🍗', name: '黄金炸鸡君',       jp: 'からあげクン レギュラー', price: 240, prop: 'bag', reply: '揚げたてのからあげクンです！つまようじお付けしますね。' },
  { id: 'nikuman',  icon: '🥟', name: '热腾腾日式肉包',   jp: '特製肉まん',         price: 160, prop: 'bag',      reply: 'ほかほかの肉まんです！夕方になると売れるんですよ。' },
  { id: 'bento',    icon: '🍱', name: '幕之内特选便当',   jp: '特製幕の内弁当',     price: 580, prop: 'bag',      reply: 'お弁当温めますか？お箸も入れておきますね！' },
  { id: 'sando',    icon: '🥪', name: '奶油草莓三明治',   jp: 'いちごクリームサンド', price: 320, prop: 'bag',    reply: '季節限定のいちごサンドです、人気商品ですよ！' },
  { id: 'umbrella', icon: '☂️', name: '东京透明塑料伞',   jp: 'ビニール傘 65cm',    price: 650, prop: 'umbrella', reply: 'ビニール傘ですね！雨の日の東京の定番です、お気をつけて！' },
];

export function createKonbiniStore({ position, rotationY = 0, gltfLoader, onDoorOpen = null }) {
  const root = new THREE.Group();
  root.name = 'KonbiniStore';
  root.position.copy(position);
  root.rotation.y = rotationY;

  // Blender local: W=5.8 (X [-2.9, +2.9]), D=5.4 (Y [-2.7, +2.7] -> Three.js Z [+2.7, -2.7])
  // Entrance sliding doors sit at Three.js local Z = +2.7, X in [-0.95, +0.95]
  const W = 5.8, D = 5.4;

  let leftDoor = null;
  let rightDoor = null;
  let leftDoorRestX = -0.47;
  let rightDoorRestX = 0.47;
  let clerkMixer = null;
  let clerkRoot = null;
  let bowTimer = 0;

  // Interior specular accent lights (subtle, complements baked Cycles GI & illuminates protagonist/clerk!)
  const intLightA = new THREE.PointLight(0xfff5e6, 4.2, 8.5, 1.8);
  intLightA.position.set(0.0, 2.85, 0.25);
  root.add(intLightA);

  const intLightB = new THREE.PointLight(0xf0f7ff, 3.2, 7.2, 1.8);
  intLightB.position.set(-0.9, 2.65, -0.45);
  root.add(intLightB);

  const texLoader = new THREE.TextureLoader();

  async function loadAssets() {
    if (!gltfLoader) return;
    const [storeGltf, giTex, clerkGltf] = await Promise.all([
      gltfLoader.loadAsync('./assets/konbini.glb?v=10').catch((e) => { console.warn('Konbini GLB err:', e); return null; }),
      texLoader.loadAsync('./assets/konbini_gi.webp?v=10').catch(() => null),
      gltfLoader.loadAsync('./assets/clerk.glb?v=10').catch((e) => { console.warn('Clerk GLB err:', e); return null; }),
    ]);

    if (giTex) {
      giTex.colorSpace = THREE.SRGBColorSpace;
      giTex.flipY = false;
      giTex.channel = 1;
      giTex.needsUpdate = true;
    }

    if (storeGltf) {
      const store = storeGltf.scene;
      const giPatched = new Set();
      store.traverse((o) => {
        if (o.name === 'Konbini_Door_L') {
          leftDoor = o;
          leftDoorRestX = o.position.x;
        } else if (o.name === 'Konbini_Door_R') {
          rightDoor = o;
          rightDoorRestX = o.position.x;
        }
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;

        const nm = (o.name || '').toLowerCase();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const hasUv1 = Boolean(o.geometry?.attributes?.uv1);

        if (nm.includes('glass') || nm.includes('winglass')) {
          o.castShadow = false;
          for (const m of mats) {
            if (!m) continue;
            m.transparent = true;
            m.opacity = 0.22;
            m.roughness = 0.06;
            m.envMapIntensity = 1.25;
            m.depthWrite = false;
          }
          return;
        }

        for (const m of mats) {
          if (!m) continue;
          const mname = (m.name || '').toLowerCase();
          m.envMapIntensity = nm.includes('floor') || nm.includes('fridge') || mname.includes('aluframe') ? 0.65 : 0.38;
          if (giTex && hasUv1 && !mname.includes('aluframe') && !giPatched.has(m)) {
            m.aoMap = null;
            m.lightMap = giTex;
            m.lightMapIntensity = 2.4 * Math.PI;
            m.needsUpdate = true;
            giPatched.add(m);
          }
        }
      });
      root.add(store);
    }

    if (clerkGltf) {
      const clerk = clerkGltf.scene;
      clerk.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.frustumCulled = false;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m) m.envMapIntensity = 0.55;
          }
        }
      });
      // Normalize height to 1.67m & rest cleanly on tiled floor behind checkout counter!
      clerk.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(clerk);
      const s = 1.67 / Math.max(0.1, b.max.y - b.min.y);
      clerk.scale.multiplyScalar(s);
      clerk.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(clerk);
      const c2 = b2.getCenter(new THREE.Vector3());

      clerkRoot = new THREE.Group();
      clerk.position.set(-c2.x, -b2.min.y, -c2.z);
      clerkRoot.add(clerk);
      // Standing behind checkout counter (Blender x=-2.18, y=+0.35 -> Three.js x=-2.18, z=-0.35) facing +X (customers!)
      clerkRoot.position.set(-2.22, 0.06, -0.35);
      clerkRoot.rotation.y = Math.PI * 0.5;
      root.add(clerkRoot);

      if (clerkGltf.animations && clerkGltf.animations.length > 0) {
        clerkMixer = new THREE.AnimationMixer(clerk);
        const act = clerkMixer.clipAction(clerkGltf.animations[0]);
        act.play();
      }
    }
  }

  loadAssets();

  const _invMat = new THREE.Matrix4();
  const _localP = new THREE.Vector3();
  const _worldDoor = new THREE.Vector3();
  const _worldClerk = new THREE.Vector3();

  let doorOpenAmount = 0;
  let doorWasOpen = false;

  // Clean 2D local-space AABB collision matching the Blender 5.8m x 5.4m Konbini!
  function resolveCollision(worldPos, radius = 0.34) {
    root.updateMatrixWorld();
    _invMat.copy(root.matrixWorld).invert();
    _localP.copy(worldPos).applyMatrix4(_invMat);

    if (_localP.x < -W * 0.5 - 1.0 || _localP.x > W * 0.5 + 1.0 || _localP.z < -D * 0.5 - 1.0 || _localP.z > D * 0.5 + 1.0) {
      return worldPos;
    }

    const boxes = [
      // Back wall + 3 Coca-Cola fridges + stocked grocery shelf (Three.js Z in [-2.7, -1.78])
      { minX: -W * 0.5 - 0.2, maxX: W * 0.5 + 0.2, minZ: -D * 0.5 - 0.2, maxZ: -1.75 },
      // Left wall
      { minX: -W * 0.5 - 0.2, maxX: -W * 0.5 + 0.20, minZ: -D * 0.5, maxZ: D * 0.5 },
      // Right wall + right-wall stocked snack shelves
      { minX: 2.08, maxX: W * 0.5 + 0.2, minZ: -D * 0.5, maxZ: D * 0.5 },
      // Front glass wall LEFT of doorway
      { minX: -W * 0.5, maxX: -0.92, minZ: D * 0.5 - 0.16, maxZ: D * 0.5 + 0.16 },
      // Front glass wall RIGHT of doorway
      { minX: 0.92, maxX: W * 0.5, minZ: D * 0.5 - 0.16, maxZ: D * 0.5 + 0.16 },
      // Checkout counter on left (Blender X=-1.52, Y in [-0.88, +1.58] -> Three.js Z in [-1.58, +0.88])
      { minX: -W * 0.5, maxX: -1.04, minZ: -1.62, maxZ: 0.92 },
      // Center island stocked snack gondola (Blender X in [0.48..1.42], Y in [-1.05..+0.35] -> Three.js Z in [-0.35..+1.05])
      { minX: 0.45, maxX: 1.44, minZ: -0.35, maxZ: 1.08 },
    ];

    let lx = _localP.x, lz = _localP.z;
    for (let pass = 0; pass < 2; pass++) {
      for (const b of boxes) {
        const cx = THREE.MathUtils.clamp(lx, b.minX, b.maxX);
        const cz = THREE.MathUtils.clamp(lz, b.minZ, b.maxZ);
        const dx = lx - cx, dz = lz - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < radius * radius) {
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            lx = cx + (dx / d) * radius;
            lz = cz + (dz / d) * radius;
          } else {
            const pL = Math.abs(lx - b.minX), pR = Math.abs(b.maxX - lx);
            const pB = Math.abs(lz - b.minZ), pF = Math.abs(b.maxZ - lz);
            const m = Math.min(pL, pR, pB, pF);
            if (m === pL) lx = b.minX - radius;
            else if (m === pR) lx = b.maxX + radius;
            else if (m === pB) lz = b.minZ - radius;
            else lz = b.maxZ + radius;
          }
        }
      }
    }

    _localP.set(lx, _localP.y, lz).applyMatrix4(root.matrixWorld);
    worldPos.x = _localP.x;
    worldPos.z = _localP.z;
    return worldPos;
  }

  function getPlayerStatus(worldPos) {
    root.updateMatrixWorld();
    _worldDoor.set(0, 0, D * 0.5).applyMatrix4(root.matrixWorld);
    _worldClerk.set(-0.72, 0, -0.35).applyMatrix4(root.matrixWorld);
    _invMat.copy(root.matrixWorld).invert();
    _localP.copy(worldPos).applyMatrix4(_invMat);

    const doorDist = Math.hypot(worldPos.x - _worldDoor.x, worldPos.z - _worldDoor.z);
    const clerkDist = Math.hypot(worldPos.x - _worldClerk.x, worldPos.z - _worldClerk.z);
    const inside = Math.abs(_localP.x) < W * 0.5 && Math.abs(_localP.z) < D * 0.5;
    return { doorDist, clerkDist, inside, nearClerk: inside && clerkDist < 2.45 };
  }

  function update(dt, elapsed, playerPos) {
    const status = getPlayerStatus(playerPos);
    const wantOpen = status.doorDist < 2.8;
    if (wantOpen && !doorWasOpen) {
      doorWasOpen = true;
      if (onDoorOpen) onDoorOpen();
    } else if (!wantOpen && status.doorDist > 3.3) {
      doorWasOpen = false;
    }

    const targetOpen = wantOpen ? 1.0 : 0.0;
    doorOpenAmount += (targetOpen - doorOpenAmount) * Math.min(1, dt * 6.5);
    if (leftDoor)  leftDoor.position.x  = leftDoorRestX  - doorOpenAmount * 0.85;
    if (rightDoor) rightDoor.position.x = rightDoorRestX + doorOpenAmount * 0.85;

    if (clerkMixer) clerkMixer.update(dt);
    if (clerkRoot) {
      if (bowTimer > 0) bowTimer = Math.max(0, bowTimer - dt);
      const bowAmt = bowTimer > 0 ? Math.sin((bowTimer / 1.1) * Math.PI) * 0.16 : 0;
      clerkRoot.rotation.z = -bowAmt;
    }
    return status;
  }

  function getEntrancePose() {
    root.updateMatrixWorld();
    const pos = new THREE.Vector3(0, 0, D * 0.5 + 2.45).applyMatrix4(root.matrixWorld);
    const look = new THREE.Vector3(0, 1.45, 0).applyMatrix4(root.matrixWorld);
    return { pos, look };
  }

  return {
    root,
    update,
    resolveCollision,
    getPlayerStatus,
    getEntrancePose,
    triggerClerkBow: () => { bowTimer = 1.1; },
  };
}
