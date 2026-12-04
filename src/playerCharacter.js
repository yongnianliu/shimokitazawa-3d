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


/* =========================================================
 *  换装目录 (服装店试衣间使用)
 *  hex = null 表示原始外观 (保留原贴图与颜色)
 * ========================================================= */
const OUTFIT_CATALOG = {
  female: {
    slots: [
      { id: 'top', name: '上衣', options: [
        { id: 'white', name: '经典白', hex: null }, { id: 'cream', name: '奶油米', hex: 0xf0e0c4 },
        { id: 'sky', name: '天空蓝', hex: 0x9cc3e6 }, { id: 'pink', name: '樱花粉', hex: 0xf0b8c6 },
        { id: 'mint', name: '薄荷绿', hex: 0xa9d8c0 }, { id: 'black', name: '墨黑', hex: 0x24252b },
        { id: 'wine', name: '酒红', hex: 0x8a2a40 }] },
      { id: 'bottom', name: '短裙', options: [
        { id: 'black', name: '经典黑', hex: null }, { id: 'navy', name: '藏青', hex: 0x1d2c4d },
        { id: 'grey', name: '烟灰', hex: 0x6b6f76 }, { id: 'khaki', name: '卡其', hex: 0xb59e7a },
        { id: 'wine', name: '酒红', hex: 0x6b1d2e }, { id: 'ivory', name: '象牙白', hex: 0xe8dfcf }] },
      { id: 'hose', name: '丝袜', options: [
        { id: 'black', name: '黑丝', hex: null }, { id: 'grey', name: '灰丝', hex: 0x4d4e55 },
        { id: 'nude', name: '肤色', hex: 0xcf9f86 }, { id: 'white', name: '白丝', hex: 0xe9e6e1 }] },
      { id: 'shoes', name: '高跟鞋', options: [
        { id: 'black', name: '漆黑', hex: null }, { id: 'red', name: '正红', hex: 0xb3122a },
        { id: 'nude', name: '裸色', hex: 0xd8b8a0 }, { id: 'white', name: '纯白', hex: 0xeeeeee },
        { id: 'navy', name: '藏青', hex: 0x1d2c4d }] },
    ],
    looks: [
      { id: 'ol', name: '经典 OL', sel: { top: 'white', bottom: 'black', hose: 'black', shoes: 'black' } },
      { id: 'sakura', name: '樱花约会', sel: { top: 'pink', bottom: 'ivory', hose: 'nude', shoes: 'nude' } },
      { id: 'cool', name: '知性蓝调', sel: { top: 'sky', bottom: 'navy', hose: 'black', shoes: 'navy' } },
      { id: 'night', name: '夜色酒红', sel: { top: 'black', bottom: 'wine', hose: 'grey', shoes: 'red' } },
      { id: 'spring', name: '春日通勤', sel: { top: 'mint', bottom: 'khaki', hose: 'nude', shoes: 'white' } },
    ],
  },
  male: {
    slots: [
      { id: 'top', name: '毛衣', options: [
        { id: 'navy', name: '藏青', hex: null }, { id: 'black', name: '墨黑', hex: 0x17181c },
        { id: 'grey', name: '麻灰', hex: 0x8b8f96 }, { id: 'oat', name: '燕麦', hex: 0xd8cdb4 },
        { id: 'wine', name: '酒红', hex: 0x6b1f2c }, { id: 'olive', name: '橄榄', hex: 0x59633f },
        { id: 'white', name: '米白', hex: 0xece9e0 }] },
      { id: 'inner', name: '内搭衬衫', options: [
        { id: 'blue', name: '浅蓝', hex: null }, { id: 'white', name: '白色', hex: 0xf2f0ea },
        { id: 'pink', name: '淡粉', hex: 0xf0cdd2 }, { id: 'black', name: '黑色', hex: 0x1c1d21 }] },
      { id: 'bottom', name: '长裤', options: [
        { id: 'dark', name: '深色', hex: null }, { id: 'khaki', name: '卡其', hex: 0xb09d7c },
        { id: 'denim', name: '牛仔蓝', hex: 0x3d5d8a }, { id: 'grey', name: '灰色', hex: 0x70747b },
        { id: 'cream', name: '米白', hex: 0xe6dfd0 }] },
      { id: 'shoes', name: '鞋子', options: [
        { id: 'default', name: '默认', hex: null }, { id: 'white', name: '小白鞋', hex: 0xf2f2f0 },
        { id: 'black', name: '黑色', hex: 0x18181b }, { id: 'red', name: '红色', hex: 0xb3122a },
        { id: 'brown', name: '棕色', hex: 0x6d4529 }] },
    ],
    looks: [
      { id: 'default', name: '深蓝学院', sel: { top: 'navy', inner: 'blue', bottom: 'dark', shoes: 'default' } },
      { id: 'street', name: '街头黑', sel: { top: 'black', inner: 'white', bottom: 'grey', shoes: 'white' } },
      { id: 'warm', name: '秋日暖调', sel: { top: 'oat', inner: 'white', bottom: 'khaki', shoes: 'brown' } },
      { id: 'forest', name: '森系橄榄', sel: { top: 'olive', inner: 'blue', bottom: 'cream', shoes: 'white' } },
      { id: 'date', name: '约会酒红', sel: { top: 'wine', inner: 'pink', bottom: 'denim', shoes: 'black' } },
    ],
  },
};

function defaultSelection(gender) {
  const sel = {};
  for (const sl of OUTFIT_CATALOG[gender].slots) sel[sl.id] = sl.options[0].id;
  return sel;
}

/* 收集每个换装槽位的材质目标 (男性：克隆共享材质，避免互相染色) */
function collectOutfitTargets(model, isFemale) {
  const t = { top: [], bottom: [], shoes: [], hose: [], inner: [] };
  model.traverse((o) => {
    if (!o.isMesh) return;
    const nm = (o.name || '');
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (isFemale) {
      mats.forEach((m) => {
        const mn = (m?.name || '');
        if (mn === 'OL_WhiteShirt') t.top.push(m);
        else if (mn === 'OL_BlackSkirt') t.bottom.push(m);
        else if (mn === 'OL_Stockings') t.hose.push(m);
        else if (mn === 'OL_PatentHeels') t.shoes.push(m);
      });
    } else {
      // glb 节点名为 Object_N (Object_8 裤子 / 9 毛衣 / 11 领口衬衫 / 15 鞋)，同时兼容含语义名称的版本
      const BY_NODE = { Object_8: 'bottom', Object_9: 'top', Object_11: 'inner', Object_15: 'shoes' };
      const slot = BY_NODE[nm] || (/Sweater/i.test(nm) ? 'top' : /Collar/i.test(nm) ? 'inner' : /Pants/i.test(nm) ? 'bottom' : /Shoes/i.test(nm) ? 'shoes' : null);
      if (!slot) return;
      const next = mats.map((m) => (m ? m.clone() : m));
      o.material = Array.isArray(o.material) ? next : next[0];
      next.forEach((m) => { if (m) t[slot].push(m); });
    }
  });
  for (const k of Object.keys(t)) {
    t[k] = t[k].map((m) => ({ m, color: m.color.clone(), map: m.map || null }));
  }
  return t;
}

function paintTargets(targets, hex, keepMap) {
  for (const it of targets) {
    const m = it.m;
    const su = m.userData?.stockingUniforms;
    if (su) {
      if (hex === null) {
        su.uNylonTint.value.setHex(0x0b090d);
        su.uSheer.value = 0.38;
      } else if (hex === 0xcf9f86) {
        // 肤色丝袜：高透肉自然光感
        su.uNylonTint.value.setHex(0xd4a48a);
        su.uSheer.value = 0.86;
      } else if (hex === 0xe9e6e1) {
        // 白丝：半透纯白丝光
        su.uNylonTint.value.setHex(0xeeeae4);
        su.uSheer.value = 0.28;
      } else {
        su.uNylonTint.value.setHex(hex);
        su.uSheer.value = 0.50;
      }
      continue;
    }
    if (hex === null) {
      m.color.copy(it.color);
      if (m.map !== it.map) { m.map = it.map; m.needsUpdate = true; }
    } else {
      m.color.setHex(hex);
      if (!keepMap && m.map) { m.map = null; m.needsUpdate = true; }
    }
  }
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
          // Physical Fresnel 20D sheer nylon stocking shader:
          // Straight-on (NdotV -> 1): translucent warm skin glow through fine nylon mesh
          // Grazing silhouette (NdotV -> 0): denser fiber path -> deep velvety black + silk sheen!
          const phys = new THREE.MeshPhysicalMaterial({
            map: null,
            color: new THREE.Color(0x141216),
            roughness: 0.36,
            metalness: 0.02,
            sheen: 0.85,
            sheenRoughness: 0.28,
            sheenColor: new THREE.Color(0x8a6b5c),
            envMapIntensity: 0.55,
          });
          phys.userData.stockingUniforms = {
            uNylonTint: { value: new THREE.Color(0x0b090d) },
            uSkinCol:   { value: new THREE.Color(0xe5bca6) },
            uSheer:     { value: 0.38 },
          };
          phys.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, phys.userData.stockingUniforms);
            shader.fragmentShader =
              `uniform vec3 uNylonTint;\nuniform vec3 uSkinCol;\nuniform float uSheer;\n` +
              shader.fragmentShader.replace(
                '#include <color_fragment>',
                `#include <color_fragment>
                {
                  vec3 nV = normalize(vNormal);
                  vec3 vV = normalize(vViewPosition);
                  float ndv = clamp(abs(dot(nV, vV)), 0.0, 1.0);
                  // Optical transmission through stretched 20D nylon weave (thinnest at center, densest at edge)
                  float trans = pow(ndv, 1.55) * uSheer;
                  vec3 sheerCol = mix(uNylonTint * 0.55, uSkinCol, trans);
                  // Subtle silk-nylon highlight band along shin/thigh center
                  float silkBand = pow(ndv, 4.2) * 0.09 + pow(1.0 - ndv, 3.0) * 0.04;
                  diffuseColor.rgb = sheerCol + vec3(silkBand * 0.95, silkBand * 0.86, silkBand * 0.82);
                }`
              );
          };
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

  const outfitTargets = collectOutfitTargets(model, isFemale);
  return { model, mixer, idleAction, walkAction, isFemale, outfitTargets };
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
  const outfitSel = { male: defaultSelection('male'), female: defaultSelection('female') };
  let speedBlend = 0;
  root.rotation.y = facingYaw;

  function syncVisibility() {
    if (avatars.male) avatars.male.model.visible = gender === 'male';
    if (avatars.female) avatars.female.model.visible = gender === 'female';
  }

  async function ensureGenderLoaded(which) {
    if (!gltfLoader || avatars[which] || loading[which]) return;
    loading[which] = true;
    const url = which === 'female' ? './assets/hero_female.glb?v=17' : './assets/hero_male.glb?v=16';
    try {
      const gltf = await gltfLoader.loadAsync(url);
      avatars[which] = prepAvatarScene(gltf, which === 'female');
      applyOutfit(which);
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

  function applyOutfit(which) {
    const av = avatars[which];
    if (!av) return;
    const cat = OUTFIT_CATALOG[which];
    for (const sl of cat.slots) {
      const opt = sl.options.find((o) => o.id === outfitSel[which][sl.id]) || sl.options[0];
      // 女上衣保留布料贴图 (仅染色)；其余槽位直接换为纯色
      paintTargets(av.outfitTargets[sl.id] || [], opt.hex, which === 'female' && sl.id === 'top');
    }
  }

  function setOutfitPart(slot, optId) {
    const sl = OUTFIT_CATALOG[gender].slots.find((x) => x.id === slot);
    if (!sl || !sl.options.some((o) => o.id === optId)) return;
    outfitSel[gender][slot] = optId;
    applyOutfit(gender);
  }

  function applyLook(lookId) {
    const look = OUTFIT_CATALOG[gender].looks.find((l) => l.id === lookId);
    if (!look) return;
    Object.assign(outfitSel[gender], look.sel);
    applyOutfit(gender);
  }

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
    getOutfitCatalog: () => OUTFIT_CATALOG[gender],
    getOutfitSelection: () => ({ ...outfitSel[gender] }),
    setOutfitPart,
    applyLook,
    setFacingYaw: (yaw) => { facingYaw = yaw; root.rotation.y = yaw; },
    getFacingYaw: () => facingYaw,
    update,
  };
}
