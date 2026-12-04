import * as THREE from 'three';

/* =========================================================
 *  AAA Photorealistic GLB Protagonist Loader (Male & Female)
 *  - Male:   Renderpeople Nathan (2K scan + real mocap walk!)
 *  - Female: CC3/CC4 Alina (realistic Asian woman + mocap idle + skeletal walk!)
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
  const bones = {};

  model.traverse((o) => {
    if (o.isBone) {
      bones[o.name.toLowerCase()] = o;
    }
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false; // Prevent skinned mesh frustum pop in close 3rd-person view!
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        m.envMapIntensity = 0.55;
        const mn = (m.name || '').toLowerCase();
        if (mn.includes('cornea')) {
          m.transparent = true;
          m.opacity = 0.18;
          m.depthWrite = false;
        } else if (mn.includes('hair') || mn.includes('bang') || mn.includes('lash')) {
          m.alphaTest = 0.35;
          m.transparent = false;
          m.side = THREE.DoubleSide;
        } else {
          // Ensure opaque cloth/skin (e.g. CC3 Camisole exported with BLEND) never disappears!
          m.transparent = false;
          m.opacity = 1.0;
          m.depthWrite = true;
        }
        if (mn.includes('skin') || mn.includes('body') || mn.includes('head') || mn.includes('arm') || mn.includes('leg')) {
          m.roughness = Math.max(m.roughness || 0.65, 0.64);
        }
      }
    }
  });

  // Avatars are ALREADY exported at exact 1:1 meter height (Female 1.68m, Male 1.78m) resting on y=0 in Blender!
  // NEVER rescale a SkinnedMesh via Box3().setFromObject() (centimeter bone space breaks Box3 and shrinks avatar 100x!).
  model.position.set(0, 0, 0);

  const mixer = new THREE.AnimationMixer(model);
  let action = null;
  if (gltf.animations && gltf.animations.length > 0) {
    action = mixer.clipAction(gltf.animations[0]);
    action.play();
  }

  // Locate key bones for procedural skeletal walk on CC3 female & hand prop attachment
  const findBone = (substrs) => {
    for (const s of substrs) {
      for (const [k, b] of Object.entries(bones)) {
        if (k.includes(s)) return b;
      }
    }
    return null;
  };

  const rigMap = {
    hip:    findBone(['cc_base_hip', '_hip_']),
    spine:  findBone(['cc_base_spine01', '_spine_01']),
    lThigh: findBone(['cc_base_l_thigh', '_upperleg_l']),
    rThigh: findBone(['cc_base_r_thigh', '_upperleg_r']),
    lCalf:  findBone(['cc_base_l_calf', '_lowerleg_l']),
    rCalf:  findBone(['cc_base_r_calf', '_lowerleg_r']),
    lArm:   findBone(['cc_base_l_upperarm', '_upperarm_l']),
    rArm:   findBone(['cc_base_r_upperarm', '_upperarm_r']),
    rHand:  findBone(['cc_base_r_hand', '_hand_r']),
  };

  // Capture rest local quaternions & hip XZ so procedural walk blends cleanly over mocap!
  const restQuat = {};
  for (const [k, b] of Object.entries(rigMap)) {
    if (b) restQuat[k] = b.quaternion.clone();
  }
  const restHipPos = rigMap.hip ? rigMap.hip.position.clone() : null;

  return { model, mixer, action, rigMap, restQuat, restHipPos, isFemale };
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

  const _qTmp = new THREE.Quaternion();
  const _axisX = new THREE.Vector3(1, 0, 0);
  const _axisY = new THREE.Vector3(0, 1, 0);
  const _axisZ = new THREE.Vector3(0, 0, 1);

  function syncVisibility() {
    if (avatars.male) avatars.male.model.visible = gender === 'male';
    if (avatars.female) avatars.female.model.visible = gender === 'female';
  }

  async function ensureGenderLoaded(which) {
    if (!gltfLoader || avatars[which] || loading[which]) return;
    loading[which] = true;
    const url = which === 'female' ? './assets/hero_female.glb?v=11' : './assets/hero_male.glb?v=11';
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

  // Lazy-load ONLY the initial active gender on boot to save iOS Safari GPU VRAM!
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
    // Position handheld coffee/drink/onigiri neatly at protagonist's right hand height
    if (propType === 'coffee' || propType === 'drink' || propType === 'onigiri') {
      prop.position.set(-0.24, gender === 'female' ? 0.96 : 1.02, 0.22);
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

    if (!av.isFemale) {
      // Nathan (Renderpeople): has a native 100% real mocap walking loop!
      if (av.action) {
        if (speedBlend > 0.08) {
          av.action.paused = false;
          av.action.timeScale = 0.65 + speedBlend * 0.72;
        } else {
          // Gently settle to neutral standing frame when idle
          av.action.paused = false;
          av.action.timeScale = 0.04;
        }
      }
      av.mixer.update(dt);
    } else {
      // Alina (CC3 realistic Asian woman): real mocap idle + smooth procedural skeletal walk stride!
      if (av.action) {
        av.action.timeScale = 0.85;
        av.action.setEffectiveWeight(Math.max(0.05, 1.0 - Math.min(1.0, speedBlend * 1.1)));
      }
      av.mixer.update(dt);

      // Lock CC_Base_Hip XZ drift from mocap so she stays centered on her feet
      if (av.rigMap.hip && av.restHipPos) {
        av.rigMap.hip.position.x = av.restHipPos.x;
        av.rigMap.hip.position.z = av.restHipPos.z;
      }

      // Blend natural skeletal walking leg/arm stride when moving!
      const w = Math.min(1.0, speedBlend);
      if (w > 0.02) {
        const s = Math.sin(walkCycle);
        const c = Math.cos(walkCycle);
        const addRot = (boneKey, axis, angle) => {
          const b = av.rigMap[boneKey];
          if (!b) return;
          _qTmp.setFromAxisAngle(axis, angle);
          b.quaternion.multiply(_qTmp);
        };
        addRot('lThigh', _axisX,  s * 0.44 * w);
        addRot('rThigh', _axisX, -s * 0.44 * w);
        addRot('lCalf',  _axisX,  Math.max(0, -c) * 0.48 * w);
        addRot('rCalf',  _axisX,  Math.max(0,  c) * 0.48 * w);
        addRot('lArm',   _axisX, -s * 0.28 * w);
        addRot('rArm',   _axisX,  s * 0.28 * w);
        addRot('spine',  _axisY,  s * 0.06 * w);
        if (av.rigMap.hip && av.restHipPos) {
          av.rigMap.hip.position.y = av.restHipPos.y + Math.abs(c) * 0.028 * w;
        }
      }
    }

    // Gentle sway on handheld umbrella/bag when walking
    if (propAnchor.children.length > 0) {
      propAnchor.position.y = Math.abs(Math.cos(walkCycle)) * 0.022 * Math.min(1, speedBlend);
      propAnchor.rotation.z = Math.sin(walkCycle) * 0.03 * Math.min(1, speedBlend);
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
