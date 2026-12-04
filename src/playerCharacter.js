import * as THREE from 'three';

/* =========================================================
 *  Articulated 1:1 Scale Tokyo Street Protagonist (Male / Female)
 *  Smooth procedural Idle / Walk / Run / Equip-Item animation
 * ========================================================= */

function mkMat(color, roughness = 0.72, metalness = 0.04, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    envMapIntensity: 0.48,
    ...extra,
  });
}

function makeCapsuleLimb(rTop, rBot, len, mat) {
  const g = new THREE.Group();
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, 14), mat);
  cyl.position.y = -len * 0.5;
  cyl.castShadow = true;
  cyl.receiveShadow = true;
  g.add(cyl);

  const capTop = new THREE.Mesh(new THREE.SphereGeometry(rTop, 12, 10), mat);
  capTop.castShadow = true;
  g.add(capTop);

  const capBot = new THREE.Mesh(new THREE.SphereGeometry(rBot, 12, 10), mat);
  capBot.position.y = -len;
  capBot.castShadow = true;
  g.add(capBot);
  return g;
}

function buildHead(isFemale, skinMat, hairMat) {
  const head = new THREE.Group();

  // Sculpted slightly oval head
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.105, 18, 16), skinMat);
  cranium.scale.set(0.92, 1.08, 0.96);
  cranium.position.y = 0.115;
  cranium.castShadow = true;
  head.add(cranium);

  // Subtle ears
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), skinMat);
    ear.scale.set(0.55, 1.15, 0.75);
    ear.position.set(sx * 0.094, 0.11, -0.005);
    head.add(ear);
  }

  // Subtle stylized-realistic facial features (facing +Z in character local space)
  const eyeMat = mkMat(0x1b1614, 0.2, 0.05);
  const browMat = mkMat(0x241b17, 0.85, 0.0);
  const lipMat = mkMat(isFemale ? 0xc47775 : 0xb88479, 0.58, 0.0);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 8, 8), eyeMat);
    eye.scale.set(1.15, isFemale ? 1.05 : 0.85, 0.5);
    eye.position.set(sx * 0.033, 0.122, 0.094);
    head.add(eye);

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.005, 0.006), browMat);
    brow.position.set(sx * 0.034, 0.140, 0.095);
    brow.rotation.z = sx * -0.08;
    head.add(brow);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.026, 6), skinMat);
  nose.rotation.x = Math.PI * 0.42;
  nose.position.set(0, 0.102, 0.103);
  head.add(nose);

  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.0055, 0.006), lipMat);
  mouth.position.set(0, 0.072, 0.094);
  head.add(mouth);

  // Layered Tokyo hairstyle (distinct silhouette from 3rd-person back view!)
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.113, 18, 16, 0, Math.PI * 2, 0, Math.PI * 0.64), hairMat);
  hairCap.scale.set(0.95, 1.08, 1.02);
  hairCap.position.set(0, 0.122, -0.008);
  hairCap.castShadow = true;
  head.add(hairCap);

  const hairBackGroup = new THREE.Group();
  head.add(hairBackGroup);

  if (isFemale) {
    // Sleek Tokyo layered mid-long dark chestnut hair with soft shoulder drape & side locks
    const backDrape = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.122, 0.25, 16, 1, false, Math.PI * 0.55, Math.PI * 0.9), hairMat);
    backDrape.position.set(0, 0.005, -0.028);
    backDrape.scale.set(1.02, 1.0, 0.85);
    backDrape.castShadow = true;
    hairBackGroup.add(backDrape);

    // Side framing locks
    for (const sx of [-1, 1]) {
      const lock = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.016, 0.22, 8), hairMat);
      lock.position.set(sx * 0.086, 0.025, 0.032);
      lock.rotation.z = sx * 0.08;
      lock.castShadow = true;
      hairBackGroup.add(lock);
    }
    // Soft bangs
    const bangs = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.048, 0.035), hairMat);
    bangs.position.set(0, 0.168, 0.084);
    bangs.rotation.x = 0.22;
    head.add(bangs);
  } else {
    // Modern Tokyo layered textured short-medium wolf cut
    const nape = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.072, 0.11, 14, 1, false, Math.PI * 0.6, Math.PI * 0.8), hairMat);
    nape.position.set(0, 0.068, -0.026);
    nape.castShadow = true;
    hairBackGroup.add(nape);

    for (let i = -2; i <= 2; i++) {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.075, 6), hairMat);
      tuft.position.set(i * 0.032, 0.178, 0.074 - Math.abs(i) * 0.014);
      tuft.rotation.x = 2.45;
      tuft.rotation.z = -i * 0.18;
      head.add(tuft);
    }
  }

  return { head, hairBackGroup };
}

function buildHandProp(propType) {
  const g = new THREE.Group();
  if (propType === 'coffee') {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.028, 0.125, 14), mkMat(0xf4f1ea, 0.65));
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.033, 0.052, 14), mkMat(0x8c5a36, 0.88));
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.041, 0.018, 14), mkMat(0x222020, 0.35));
    lid.position.y = 0.068;
    g.add(cup, sleeve, lid);
    g.position.set(0, -0.02, 0.04);
  } else if (propType === 'drink') {
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.17, 14), mkMat(0x4c9e58, 0.18, 0.05, { transparent: true, opacity: 0.88 }));
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0335, 0.0335, 0.07, 14), mkMat(0xf2efe4, 0.55));
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.015, 0.02, 10), mkMat(0x1f6b36, 0.4));
    cap.position.y = 0.095;
    g.add(bottle, label, cap);
    g.position.set(0, -0.02, 0.04);
  } else if (propType === 'onigiri') {
    const tri = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.032, 3), mkMat(0xf8f6f0, 0.82));
    tri.rotation.x = Math.PI * 0.5;
    const nori = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.055, 0.035), mkMat(0x1a2018, 0.78));
    nori.position.y = -0.016;
    g.add(tri, nori);
    g.position.set(0, -0.01, 0.045);
  } else if (propType === 'umbrella') {
    // Classic Japanese 65cm translucent vinyl Konbini umbrella (ビニール傘)!
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.92, 8), mkMat(0xc8cdd4, 0.25, 0.85));
    shaft.position.y = 0.42;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.009, 8, 12, Math.PI), mkMat(0xf2f2f2, 0.4));
    handle.position.set(0, -0.04, -0.042);
    handle.rotation.y = Math.PI * 0.5;
    handle.rotation.z = Math.PI;
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xeef5ff,
      roughness: 0.14,
      metalness: 0.05,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      envMapIntensity: 1.1,
    });
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.54, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.36), canopyMat);
    canopy.position.y = 0.36;
    canopy.castShadow = true;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.06, 8), mkMat(0xdadada, 0.4));
    tip.position.y = 0.92;
    g.add(shaft, handle, canopy, tip);
    g.position.set(0.02, 0.04, 0.08);
    g.rotation.x = -0.18;
  } else if (propType === 'bag') {
    // White Konbini shopping bag
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.26, 0.11), mkMat(0xf4f6f4, 0.52, 0.02, { transparent: true, opacity: 0.92 }));
    bag.position.y = -0.18;
    bag.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.224, 0.036, 0.114), mkMat(0x1f9e52, 0.6));
    stripe.position.y = -0.15;
    g.add(bag, stripe);
    g.position.set(0, -0.02, 0.02);
  }
  return g;
}

function buildAvatarRig(gender) {
  const isFemale = gender === 'female';
  const rig = new THREE.Group();

  const skinMat = mkMat(isFemale ? 0xf2cfb8 : 0xe9c2a6, 0.66, 0.0);
  const hairMat = mkMat(isFemale ? 0x241916 : 0x1a1716, 0.62, 0.04);
  const jacketMat = mkMat(isFemale ? 0xcfb99e : 0x263142, 0.78, 0.04);
  const innerMat = mkMat(isFemale ? 0x2b2830 : 0xebe9e4, 0.82, 0.0);
  const lowerMat = mkMat(isFemale ? 0x352e3a : 0x292d36, 0.84, 0.02);
  const tightsMat = mkMat(0x232229, 0.76, 0.02);
  const shoeMat = mkMat(isFemale ? 0x2d211d : 0xe8e8e6, 0.46, 0.08);
  const soleMat = mkMat(isFemale ? 0x1a1412 : 0x2c3648, 0.75, 0.02);
  const bagMat = mkMat(isFemale ? 0x5c3628 : 0x1f2229, 0.56, 0.08);

  const hipY = isFemale ? 0.86 : 0.92;
  const thighLen = isFemale ? 0.39 : 0.42;
  const shinLen = isFemale ? 0.39 : 0.42;
  const torsoH = isFemale ? 0.44 : 0.48;
  const shoulderW = isFemale ? 0.165 : 0.205;
  const hipW = isFemale ? 0.090 : 0.096;

  // Hips root
  const hips = new THREE.Group();
  hips.position.y = hipY;
  rig.add(hips);

  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(isFemale ? 0.115 : 0.125, isFemale ? 0.135 : 0.13, 0.13, 14), lowerMat);
  pelvis.scale.set(1.08, 1.0, 0.78);
  pelvis.castShadow = true;
  hips.add(pelvis);

  // Female pleated midi skirt
  let skirt = null;
  if (isFemale) {
    skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.195, 0.44, 18), lowerMat);
    skirt.scale.set(1.06, 1.0, 0.88);
    skirt.position.y = -0.19;
    skirt.castShadow = true;
    skirt.receiveShadow = true;
    hips.add(skirt);
  }

  // Torso
  const torso = new THREE.Group();
  torso.position.y = 0.05;
  hips.add(torso);

  // Inner shirt
  const chestInner = new THREE.Mesh(
    new THREE.CylinderGeometry(isFemale ? 0.118 : 0.145, isFemale ? 0.105 : 0.125, torsoH, 16),
    innerMat,
  );
  chestInner.scale.set(1.12, 1.0, 0.72);
  chestInner.position.y = torsoH * 0.5;
  chestInner.castShadow = true;
  torso.add(chestInner);

  // Open-front Tokyo street jacket / cropped trench coat
  const jacketBody = new THREE.Mesh(
    new THREE.CylinderGeometry(isFemale ? 0.132 : 0.162, isFemale ? 0.128 : 0.145, torsoH + 0.06, 16, 1, false, Math.PI * 0.18, Math.PI * 1.64),
    jacketMat,
  );
  jacketBody.scale.set(1.14, 1.0, 0.78);
  jacketBody.position.y = torsoH * 0.48;
  jacketBody.castShadow = true;
  jacketBody.receiveShadow = true;
  torso.add(jacketBody);

  // Jacket collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(isFemale ? 0.072 : 0.084, 0.022, 8, 14), jacketMat);
  collar.rotation.x = Math.PI * 0.5;
  collar.position.set(0, torsoH + 0.005, -0.006);
  torso.add(collar);

  // Accessory: Male commuter backpack / Female leather crossbody bag
  if (isFemale) {
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.009, 6, 20), bagMat);
    strap.scale.set(0.72, 1.28, 0.52);
    strap.position.set(0.01, 0.21, 0.0);
    strap.rotation.z = 0.48;
    torso.add(strap);

    const purse = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.055), bagMat);
    purse.position.set(-0.145, -0.02, -0.02);
    purse.rotation.y = 0.22;
    purse.castShadow = true;
    torso.add(purse);
  } else {
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.34, 0.115), bagMat);
    pack.position.set(0, torsoH * 0.52, -0.145);
    pack.castShadow = true;
    pack.receiveShadow = true;
    torso.add(pack);
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.13, 0.045), mkMat(0x16181f, 0.62, 0.06));
    pocket.position.set(0, torsoH * 0.32, -0.205);
    torso.add(pocket);
  }

  // Neck & Head
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.046, 0.08, 10), skinMat);
  neck.position.y = torsoH + 0.035;
  torso.add(neck);

  const { head, hairBackGroup } = buildHead(isFemale, skinMat, hairMat);
  head.position.y = torsoH + 0.055;
  torso.add(head);

  // Arms
  const armLen = isFemale ? 0.24 : 0.27;
  const forearmLen = isFemale ? 0.22 : 0.25;
  const makeArm = (sx) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(sx * shoulderW, torsoH - 0.04, 0);
    torso.add(shoulder);
    const upper = makeCapsuleLimb(isFemale ? 0.042 : 0.050, isFemale ? 0.036 : 0.043, armLen, jacketMat);
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -armLen;
    shoulder.add(elbow);
    const lower = makeCapsuleLimb(isFemale ? 0.035 : 0.041, isFemale ? 0.028 : 0.033, forearmLen, jacketMat);
    elbow.add(lower);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(isFemale ? 0.030 : 0.035, 10, 8), skinMat);
    hand.position.y = -forearmLen - 0.015;
    hand.castShadow = true;
    elbow.add(hand);

    const propSlot = new THREE.Group();
    propSlot.position.y = -forearmLen - 0.02;
    elbow.add(propSlot);
    return { shoulder, elbow, propSlot };
  };
  const leftArm = makeArm(1);
  const rightArm = makeArm(-1);

  // Legs
  const makeLeg = (sx) => {
    const hip = new THREE.Group();
    hip.position.set(sx * hipW, -0.04, 0);
    hips.add(hip);
    const thigh = makeCapsuleLimb(isFemale ? 0.058 : 0.068, isFemale ? 0.045 : 0.054, thighLen, isFemale ? tightsMat : lowerMat);
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -thighLen;
    hip.add(knee);
    const shin = makeCapsuleLimb(isFemale ? 0.043 : 0.051, isFemale ? 0.032 : 0.038, shinLen, isFemale ? tightsMat : lowerMat);
    knee.add(shin);

    const foot = new THREE.Group();
    foot.position.y = -shinLen;
    knee.add(foot);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(isFemale ? 0.075 : 0.088, 0.055, isFemale ? 0.20 : 0.23), shoeMat);
    shoe.position.set(0, -0.026, 0.045);
    shoe.castShadow = true;
    foot.add(shoe);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(isFemale ? 0.078 : 0.092, 0.018, isFemale ? 0.21 : 0.24), soleMat);
    sole.position.set(0, -0.054, 0.045);
    foot.add(sole);
    return { hip, knee };
  };
  const leftLeg = makeLeg(1);
  const rightLeg = makeLeg(-1);

  return { rig, hips, torso, head, hairBackGroup, skirt, leftArm, rightArm, leftLeg, rightLeg, hipY };
}

export function createProtagonist(initialGender = 'female') {
  const root = new THREE.Group();
  root.name = 'Protagonist';

  const rigs = {
    male: buildAvatarRig('male'),
    female: buildAvatarRig('female'),
  };
  root.add(rigs.male.rig);
  root.add(rigs.female.rig);

  let gender = initialGender === 'male' ? 'male' : 'female';
  let activeRig = rigs[gender];
  rigs.male.rig.visible = gender === 'male';
  rigs.female.rig.visible = gender === 'female';

  let equippedProp = null;
  let propType = null;
  let walkCycle = 0;
  let speedBlend = 0;
  let facingYaw = Math.PI; // Facing -Z (down the Tokyo alley) by default!
  root.rotation.y = facingYaw;

  function setGender(next) {
    gender = next === 'male' ? 'male' : 'female';
    rigs.male.rig.visible = gender === 'male';
    rigs.female.rig.visible = gender === 'female';
    activeRig = rigs[gender];
    if (propType) equipItem(propType);
  }

  function equipItem(type) {
    for (const r of Object.values(rigs)) {
      while (r.rightArm.propSlot.children.length > 0) {
        r.rightArm.propSlot.remove(r.rightArm.propSlot.children[0]);
      }
    }
    propType = type || null;
    if (propType) {
      equippedProp = buildHandProp(propType);
      activeRig.rightArm.propSlot.add(equippedProp);
    } else {
      equippedProp = null;
    }
  }

  function update(dt, elapsed, moveSpeed, targetYaw) {
    // Smoothly turn character toward movement direction
    if (moveSpeed > 0.05 && targetYaw !== null && targetYaw !== undefined) {
      let diff = ((targetYaw - facingYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      facingYaw += diff * Math.min(1, dt * 11.0);
      root.rotation.y = facingYaw;
    }

    const targetBlend = THREE.MathUtils.clamp(moveSpeed / 2.2, 0, 1.35);
    speedBlend += (targetBlend - speedBlend) * Math.min(1, dt * 10.0);
    walkCycle += dt * (4.2 + speedBlend * 5.6);

    const r = activeRig;
    const w = Math.min(speedBlend, 1.25);
    const s = Math.sin(walkCycle);
    const c = Math.cos(walkCycle);

    // Subtle idle breathing + walking hip bounce
    const breathe = Math.sin(elapsed * 2.1) * 0.006;
    r.hips.position.y = r.hipY + breathe + Math.abs(c) * 0.024 * w;
    r.torso.rotation.x = 0.045 * w;
    r.torso.rotation.y = s * 0.065 * w;
    r.head.rotation.y = Math.sin(elapsed * 0.7) * 0.07 * (1.0 - Math.min(1, w)) - s * 0.03 * w;
    r.head.rotation.x = -0.02 * w + Math.sin(elapsed * 1.1) * 0.015;

    // Legs stride & knee bend
    const legSwing = 0.56 * w;
    r.leftLeg.hip.rotation.x = s * legSwing;
    r.rightLeg.hip.rotation.x = -s * legSwing;
    r.leftLeg.knee.rotation.x = Math.max(0, -c) * 0.52 * w;
    r.rightLeg.knee.rotation.x = Math.max(0, c) * 0.52 * w;

    // Arms counter-swing (with dedicated holding pose when carrying umbrella/coffee/bag!)
    const armSwing = 0.44 * w;
    r.leftArm.shoulder.rotation.x = -s * armSwing;
    r.leftArm.shoulder.rotation.z = 0.06;
    r.leftArm.elbow.rotation.x = -0.18 - Math.max(0, s) * 0.25 * w;

    if (propType === 'umbrella') {
      r.rightArm.shoulder.rotation.x = -1.18 + s * 0.05 * w;
      r.rightArm.shoulder.rotation.z = -0.14;
      r.rightArm.elbow.rotation.x = -0.68;
    } else if (propType === 'coffee' || propType === 'drink' || propType === 'onigiri') {
      r.rightArm.shoulder.rotation.x = -0.42 + s * 0.08 * w;
      r.rightArm.shoulder.rotation.z = -0.08;
      r.rightArm.elbow.rotation.x = -1.05;
    } else if (propType === 'bag') {
      r.rightArm.shoulder.rotation.x = s * armSwing * 0.45;
      r.rightArm.shoulder.rotation.z = -0.16;
      r.rightArm.elbow.rotation.x = -0.18;
    } else {
      r.rightArm.shoulder.rotation.x = s * armSwing;
      r.rightArm.shoulder.rotation.z = -0.06;
      r.rightArm.elbow.rotation.x = -0.18 - Math.max(0, -s) * 0.25 * w;
    }

    if (r.hairBackGroup) {
      r.hairBackGroup.rotation.x = 0.06 * w + Math.sin(walkCycle * 2) * 0.03 * w;
    }
  }

  return {
    root,
    setGender,
    getGender: () => gender,
    equipItem,
    getEquipped: () => propType,
    setFacingYaw: (yaw) => { facingYaw = yaw; root.rotation.y = yaw; },
    getFacingYaw: () => facingYaw,
    update,
  };
}
