import * as THREE from 'three';

/* =========================================================
 *  AAA Photorealistic East Asian Protagonist Loader (Male & Female)
 *  - Female: Realistic East Asian Woman (Mixamo rig, verified Idle + Walk clips, NO Draco)
 *  - Male:   Realistic East Asian Man (Ch31 Mixamo rig, verified Idle + Walk clips, NO Draco)
 * ========================================================= */

function mkMat(color, roughness = 0.65, metalness = 0.05, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.65, ...extra });
}

function buildHandProp(propType) {
  const g = new THREE.Group();
  if (propType === 'coffee') {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.028, 0.125, 14), mkMat(0xf4f1ea, 0.65));
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.033, 0.052, 14), mkMat(0x8c5a36, 0.88));
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.041, 0.018, 14), mkMat(0x222020, 0.35));
    lid.position.y = 0.068;
    g.add(cup, sleeve, lid);
    g.position.set(0.02, 0.04, 0.02);
  } else if (propType === 'drink') {
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.17, 14), mkMat(0x4c9e58, 0.16, 0.05, { transparent: true, opacity: 0.88 }));
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0335, 0.0335, 0.07, 14), mkMat(0xf2efe4, 0.55));
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.015, 0.02, 10), mkMat(0x1f6b36, 0.4));
    cap.position.y = 0.095;
    g.add(bottle, label, cap);
    g.position.set(0.02, 0.04, 0.02);
  } else if (propType === 'onigiri') {
    const tri = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.032, 3), mkMat(0xf8f6f0, 0.82));
    tri.rotation.x = Math.PI * 0.5;
    const nori = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.055, 0.035), mkMat(0x1a2018, 0.78));
    nori.position.y = -0.016;
    g.add(tri, nori);
    g.position.set(0.02, 0.04, 0.02);
  } else if (propType === 'umbrella') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.96, 8), mkMat(0xc8cdd4, 0.25, 0.85));
    shaft.position.y = 0.44;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.009, 8, 12, Math.PI), mkMat(0xf2f2f2, 0.4));
    handle.position.set(0, -0.04, -0.042);
    handle.rotation.y = Math.PI * 0.5;
    handle.rotation.z = Math.PI;
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xeef5ff, roughness: 0.14, metalness: 0.05,
      transparent: true, opacity: 0.42, side: THREE.DoubleSide, envMapIntensity: 1.15,
    });
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.55, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.36), canopyMat);
    canopy.position.y = 0.38;
    canopy.castShadow = true;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.06, 8), mkMat(0xdadada, 0.4));
    tip.position.y = 0.94;
    g.add(shaft, handle, canopy, tip);
    g.position.set(-0.22, 1.24, 0.12);
    g.rotation.x = -0.10;
  } else if (propType === 'bag') {
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.26, 0.11), mkMat(0xf4f6f4, 0.52, 0.02, { transparent: true, opacity: 0.92 }));
    bag.position.y = -0.14;
    bag.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.224, 0.036, 0.114), mkMat(0x1f9e52, 0.6));
    stripe.position.y = -0.11;
    g.add(bag, stripe);
    g.position.set(-0.28, 0.72, 0.06);
  }
  return g;
}

function prepAvatarScene(gltf, isFemale) {
  const model = gltf.scene;

  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false; // Prevent skinned mesh frustum pop in close 3rd-person view
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const nextMats = mats.map((m) => {
        if (!m) return m;
        const mn = (m.name || '').toLowerCase();
        if (mn.includes('stockings')) {
          // Real-time WebGL sheer black nylon stocking sheen (Fresnel silk highlight!)
          const phys = new THREE.MeshPhysicalMaterial({
            map: m.map || null,
            color: m.color ? m.color.clone() : new THREE.Color(0xffffff),
            roughness: 0.34,
            metalness: 0.04,
            sheen: 0.68,
            sheenRoughness: 0.34,
            sheenColor: new THREE.Color(0x5a4136),
            envMapIntensity: 0.72,
          });
          phys.name = m.name;
          return phys;
        }
        m.envMapIntensity = mn.includes('patent') || mn.includes('buckle') ? 1.10 : 0.52;
        if (mn.includes('hair') || mn.includes('lash')) {
          m.alphaTest = 0.35;
          m.transparent = false;
          m.depthWrite = true;
          m.side = THREE.DoubleSide;
          m.roughness = Math.max(m.roughness ?? 0.85, 0.82);
        } else if (mn.includes('patent') || mn.includes('buckle') || mn.includes('pearl') || mn.includes('belt')) {
          m.transparent = false;
          m.opacity = 1.0;
          m.depthWrite = true;
        } else {
          m.transparent = false;
          m.opacity = 1.0;
          m.depthWrite = true;
          m.roughness = Math.max(m.roughness ?? 0.72, 0.68);
        }
        return m;
      });
      o.material = Array.isArray(o.material) ? nextMats : nextMats[0];
    }
  });

  // Both Asian avatars are pre-normalized in Blender to real human height (Female 1.66m, Male 1.80m) grounded at y=0.
  model.position.set(0, 0, 0);

  const mixer = new THREE.AnimationMixer(model);
  const anims = gltf.animations || [];
  const idleClip = anims.find((c) => /idle/i.test(c.name)) || anims[0] || null;
  const walkClip = anims.find((c) => /walk/i.test(c.name)) || null;

  let idleAction = null;
  let walkAction = null;

  if (idleClip) {
    idleAction = mixer.clipAction(idleClip);
    idleAction.setLoop(THREE.LoopRepeat, Infinity);
    idleAction.setEffectiveWeight(1.0);
    idleAction.play();
  }
  if (walkClip) {
    walkAction = mixer.clipAction(walkClip);
    walkAction.setLoop(THREE.LoopRepeat, Infinity);
    walkAction.setEffectiveWeight(0.0);
    walkAction.play();
  }

  return { model, mixer, idleAction, walkAction, isFemale };
}

export function createProtagonist(initialGender = 'female', gltfLoader = null) {
  const root = new THREE.Group();
  root.name = 'Protagonist';

  const propAnchor = new THREE.Group();
  root.add(propAnchor);

  const avatars = { male: null, female: null };
  const loading = { male: false, female: false };
  let gender = initialGender === 'male' ? 'male' : 'female';
  let propType = null;
  let facingYaw = Math.PI;
  let walkCycle = 0;
  let speedBlend = 0;
  root.rotation.y = facingYaw;

  function syncVisibility() {
    if (avatars.male) avatars.male.model.visible = gender === 'male';
    if (avatars.female) avatars.female.model.visible = gender === 'female';
  }

  async function ensureGenderLoaded(which) {
    if (!gltfLoader || avatars[which] || loading[which]) return;
    loading[which] = true;
    const url = which === 'female' ? './assets/hero_female.glb?v=14' : './assets/hero_male.glb?v=14';
    try {
      const gltf = await gltfLoader.loadAsync(url);
      avatars[which] = prepAvatarScene(gltf, which === 'female');
      root.add(avatars[which].model);
      syncVisibility();
    } catch (e) {
      console.warn(`Avatar ${which} GLB err:`, e);
    } finally {
      loading[which] = false;
    }
  }

  // Lazy-load ONLY the active gender on boot to preserve iOS Safari GPU VRAM budget
  if (gltfLoader) ensureGenderLoaded(gender);

  function setGender(next) {
    gender = next === 'male' ? 'male' : 'female';
    syncVisibility();
    ensureGenderLoaded(gender);
    if (propType) equipItem(propType);
  }

  function equipItem(type) {
    while (propAnchor.children.length > 0) propAnchor.remove(propAnchor.children[0]);
    propType = type || null;
    if (!propType) return;
    const prop = buildHandProp(propType);
    if (propType === 'coffee' || propType === 'drink' || propType === 'onigiri') {
      prop.position.set(-0.24, gender === 'female' ? 0.94 : 1.02, 0.22);
    }
    propAnchor.add(prop);
  }

  function update(dt, elapsed, moveSpeed, targetYaw) {
    if (moveSpeed > 0.05 && targetYaw !== null && targetYaw !== undefined) {
      const diff = ((targetYaw - facingYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      facingYaw += diff * Math.min(1, dt * 11.0);
      root.rotation.y = facingYaw;
    }

    const targetBlend = THREE.MathUtils.clamp(moveSpeed / 2.2, 0, 1.35);
    speedBlend += (targetBlend - speedBlend) * Math.min(1, dt * 9.0);
    walkCycle += dt * (4.0 + speedBlend * 5.2);

    const av = avatars[gender];
    if (!av) return;

    // Smoothly crossfade verified Mixamo Idle <-> Walk animations (ZERO procedural bone hacks!)
    const walkW = THREE.MathUtils.clamp(speedBlend, 0, 1);
    if (av.idleAction && av.walkAction) {
      av.idleAction.setEffectiveWeight(1.0 - walkW);
      av.idleAction.timeScale = 1.0;
      av.walkAction.setEffectiveWeight(walkW);
      av.walkAction.timeScale = 0.82 + speedBlend * 0.38;
    } else if (av.idleAction) {
      av.idleAction.timeScale = 1.0;
    }
    av.mixer.update(dt);

    // Gentle sway on handheld umbrella/bag when walking
    if (propAnchor.children.length > 0) {
      propAnchor.position.y = Math.abs(Math.cos(walkCycle)) * 0.020 * walkW;
      propAnchor.rotation.z = Math.sin(walkCycle) * 0.025 * walkW;
    }
  }

  return {
    root,
    ensureGenderLoaded,
    setGender,
    getGender: () => gender,
    equipItem,
    getEquipped: () => propType,
    setFacingYaw: (yaw) => { facingYaw = yaw; root.rotation.y = yaw; },
    getFacingYaw: () => facingYaw,
    update,
  };
}
