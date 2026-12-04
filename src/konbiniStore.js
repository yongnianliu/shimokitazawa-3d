import * as THREE from 'three';

/* =========================================================
 *  Enterable 1:1 Japanese Convenience Store (下北沢マート 24H)
 *  Automatic sliding doors + glowing shelves + animated Clerk NPC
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

function makeCanvasTex(w, h, drawFn, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  drawFn(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function makeFasciaTexture() {
  return makeCanvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#f4f7f5';
    g.fillRect(0, 0, w, h);
    // Classic Japanese Konbini tri-stripe top/bottom bands (Emerald green + Sky blue + Warm orange)
    g.fillStyle = '#0e9f5c';
    g.fillRect(0, 0, w, 44);
    g.fillStyle = '#1b8fd8';
    g.fillRect(0, 44, w, 18);
    g.fillStyle = '#f28b25';
    g.fillRect(0, h - 32, w, 32);

    // Title text
    g.fillStyle = '#12382b';
    g.font = '700 68px "Zen Kaku Gothic New", "Noto Sans SC", sans-serif';
    g.textBaseline = 'middle';
    g.fillText('SHIMOKITA MART', 42, 128);

    // 24H pill badge
    g.fillStyle = '#0e9f5c';
    g.fillRect(676, 82, 130, 86);
    g.fillStyle = '#ffffff';
    g.font = '700 48px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('24H', 741, 127);

    // Subtitle
    g.textAlign = 'left';
    g.fillStyle = '#245242';
    g.font = '700 28px "Noto Sans SC", sans-serif';
    g.fillText('下北沢マート · 酒・たばこ・ATM', 44, 184);

    // Convenience icon tag on right
    g.fillStyle = '#e05a2b';
    g.font = '700 32px "Noto Sans SC", sans-serif';
    g.fillText('営業中', 838, 128);
  });
}

function makeCoolerTexture() {
  return makeCanvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#d8e4ea';
    g.fillRect(0, 0, w, h);
    const palette = ['#2d8a4e', '#e04f3d', '#2f7ac7', '#f0a830', '#48b285', '#f5f5f2', '#9c4c8c', '#c97832', '#2b4f82'];
    const rows = 5;
    const rowH = h / rows;
    for (let r = 0; r < rows; r++) {
      const y0 = r * rowH;
      // Backlight LED glow inside shelf
      const grad = g.createLinearGradient(0, y0, 0, y0 + rowH);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.25, '#dce8ef');
      grad.addColorStop(1, '#9ab0bf');
      g.fillStyle = grad;
      g.fillRect(0, y0, w, rowH - 12);

      // Colorful Japanese beverage bottles & cans
      for (let x = 14; x < w - 22; x += 28) {
        const col = palette[(r * 7 + Math.floor(x / 28)) % palette.length];
        const bh = rowH * (0.56 + ((x * 13 + r) % 3) * 0.08);
        g.fillStyle = col;
        g.fillRect(x, y0 + rowH - 14 - bh, 20, bh);
        // White label band
        g.fillStyle = 'rgba(255,255,255,0.82)';
        g.fillRect(x + 1, y0 + rowH - 14 - bh * 0.65, 18, bh * 0.34);
        // Cap
        g.fillStyle = '#f2f2f2';
        g.fillRect(x + 5, y0 + rowH - 14 - bh - 6, 10, 6);
      }
      // Shelf rail + price tags
      g.fillStyle = '#e5ecee';
      g.fillRect(0, y0 + rowH - 12, w, 12);
      g.fillStyle = '#d93829';
      for (let x = 16; x < w - 30; x += 56) g.fillRect(x, y0 + rowH - 10, 26, 8);
    }
    // Vertical glass door mullions
    g.fillStyle = '#33404a';
    for (const mx of [0, w * 0.33, w * 0.66, w - 8]) g.fillRect(mx, 0, 8, h);
  });
}

function makeShelfTexture() {
  return makeCanvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#ece9e2';
    g.fillRect(0, 0, w, h);
    const colors = ['#e65c40', '#f0b63a', '#3ea368', '#3c7ec9', '#f2e8d5', '#c84b6b', '#524844', '#6fb84f'];
    const rows = 4;
    const rowH = h / rows;
    for (let r = 0; r < rows; r++) {
      const y0 = r * rowH;
      g.fillStyle = '#d8d4ca';
      g.fillRect(0, y0 + 8, w, rowH - 22);
      for (let x = 12; x < w - 34; x += 38) {
        const col = colors[(r * 5 + Math.floor(x / 38)) % colors.length];
        const ph = rowH * (0.48 + ((x + r * 3) % 3) * 0.12);
        g.fillStyle = col;
        g.fillRect(x, y0 + rowH - 16 - ph, 32, ph);
        g.fillStyle = 'rgba(255,255,255,0.75)';
        g.fillRect(x + 4, y0 + rowH - 16 - ph + 8, 24, ph * 0.32);
      }
      g.fillStyle = '#f5f4f0';
      g.fillRect(0, y0 + rowH - 16, w, 16);
      g.fillStyle = '#2d8a4e';
      for (let x = 14; x < w - 30; x += 48) g.fillRect(x, y0 + rowH - 12, 24, 9);
    }
  });
}

function makeFloorTileTexture() {
  return makeCanvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#e5e3dc';
    g.fillRect(0, 0, w, h);
    const s = 64;
    for (let y = 0; y < h; y += s) {
      for (let x = 0; x < w; x += s) {
        g.fillStyle = ((x / s + y / s) % 2 === 0) ? '#eceae3' : '#e1dfd7';
        g.fillRect(x + 1, y + 1, s - 2, s - 2);
      }
    }
    g.strokeStyle = 'rgba(110,115,120,0.28)';
    g.lineWidth = 2;
    for (let i = 0; i <= w; i += s) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke();
    }
  });
}

function makeWindowDecalTexture() {
  return makeCanvasTex(512, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    // Frosted horizontal privacy stripe in mid-glass (authentic Japanese Konbini decal!)
    g.fillStyle = 'rgba(255,255,255,0.78)';
    g.fillRect(0, h * 0.44, w, 34);
    g.fillStyle = 'rgba(14,159,92,0.88)';
    g.fillRect(0, h * 0.44, w, 6);
    g.fillStyle = 'rgba(242,139,37,0.88)';
    g.fillRect(0, h * 0.44 + 28, w, 6);

    g.fillStyle = '#12382b';
    g.font = '700 18px "Noto Sans SC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('いらっしゃいませ  ·  24時間営業  ·  自動ドア', w / 2, h * 0.44 + 17);
  });
}

function buildClerkNPC() {
  const clerk = new THREE.Group();
  clerk.name = 'KonbiniClerk';

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1ccb4, roughness: 0.65 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1e1816, roughness: 0.62 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x168c54, roughness: 0.72 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf4f7f5, roughness: 0.72 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xf2f4f2, roughness: 0.78 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x252830, roughness: 0.85 });

  // Lower body (behind counter)
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.88, 12), pantsMat);
  legs.position.y = 0.44;
  clerk.add(legs);

  // Upper body pivot (for polite Japanese bow おじぎ!)
  const upper = new THREE.Group();
  upper.position.y = 0.88;
  clerk.add(upper);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.13, 0.48, 14), vestMat);
  torso.scale.set(1.12, 1.0, 0.76);
  torso.position.y = 0.24;
  torso.castShadow = true;
  upper.add(torso);

  // Classic Konbini white horizontal stripe & name badge
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.149, 0.144, 0.065, 14), stripeMat);
  band.scale.set(1.12, 1.0, 0.77);
  band.position.y = 0.34;
  upper.add(band);

  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.028, 0.008), new THREE.MeshStandardMaterial({ color: 0xfff8dc, roughness: 0.4 }));
  badge.position.set(0.065, 0.34, 0.115);
  upper.add(badge);

  // Arms
  const makeArm = (sx) => {
    const a = new THREE.Group();
    a.position.set(sx * 0.185, 0.42, 0);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.036, 0.22, 10), shirtMat);
    sleeve.position.y = -0.11;
    a.add(sleeve);
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.026, 0.22, 10), skinMat);
    fore.position.y = -0.32;
    a.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), skinMat);
    hand.position.y = -0.44;
    a.add(hand);
    upper.add(a);
    return a;
  };
  const leftArm = makeArm(1);
  const rightArm = makeArm(-1);

  // Neck & Head
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.046, 0.075, 10), skinMat);
  neck.position.y = 0.51;
  upper.add(neck);

  const head = new THREE.Group();
  head.position.y = 0.54;
  upper.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 14), skinMat);
  skull.scale.set(0.92, 1.06, 0.96);
  skull.position.y = 0.11;
  skull.castShadow = true;
  head.add(skull);

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.112, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
  hair.scale.set(0.95, 1.08, 1.02);
  hair.position.set(0, 0.118, -0.008);
  head.add(hair);

  // Friendly eyes & Konbini cap visor
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1b1512, roughness: 0.2 });
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), eyeMat);
    e.position.set(sx * 0.034, 0.118, 0.094);
    head.add(e);
  }
  const smile = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.006, 0.006), new THREE.MeshStandardMaterial({ color: 0xc26e68, roughness: 0.6 }));
  smile.position.set(0, 0.072, 0.095);
  head.add(smile);

  // Green Konbini cap
  const capDome = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), vestMat);
  capDome.position.set(0, 0.145, 0);
  head.add(capDome);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 0.09), vestMat);
  visor.position.set(0, 0.165, 0.11);
  visor.rotation.x = 0.18;
  head.add(visor);

  let bowTimer = 0;

  return {
    root: clerk,
    triggerBow() { bowTimer = 1.25; },
    update(dt, elapsed, playerNear) {
      if (bowTimer > 0) bowTimer = Math.max(0, bowTimer - dt);
      const bowAmt = bowTimer > 0 ? Math.sin((bowTimer / 1.25) * Math.PI) * 0.42 : 0;
      upper.rotation.x = bowAmt + Math.sin(elapsed * 1.9) * 0.015;
      head.rotation.y = Math.sin(elapsed * 0.85) * 0.08;
      // Friendly wave when player walks near counter!
      if (playerNear && bowTimer <= 0) {
        rightArm.rotation.x = -0.55;
        rightArm.rotation.z = -0.25 + Math.sin(elapsed * 5.2) * 0.16;
      } else {
        rightArm.rotation.x += (0 - rightArm.rotation.x) * Math.min(1, dt * 6);
        rightArm.rotation.z += (-0.08 - rightArm.rotation.z) * Math.min(1, dt * 6);
      }
      leftArm.rotation.x = -0.18;
      leftArm.rotation.z = 0.08;
    },
  };
}

export function createKonbiniStore({ position, rotationY = 0, onDoorOpen = null }) {
  const root = new THREE.Group();
  root.name = 'KonbiniStore';
  root.position.copy(position);
  root.rotation.y = rotationY;

  // Store local coordinates:
  // Width X: [-2.7, +2.7] (5.4m), Depth Z: [-2.6, +2.6] (5.2m), Height Y: [0, 3.3m]
  // Entrance sliding doors sit centered at local Z = +2.6, X in [-0.95, +0.95] (1.9m wide!)
  const W = 5.4, D = 5.2, H = 3.3;

  const wallOutMat = new THREE.MeshStandardMaterial({ color: 0xd9dad6, roughness: 0.82, metalness: 0.04, envMapIntensity: 0.35 });
  const wallInMat  = new THREE.MeshStandardMaterial({ color: 0xf1f0eb, roughness: 0.78, metalness: 0.02, envMapIntensity: 0.25 });
  const trimMat    = new THREE.MeshStandardMaterial({ color: 0x2d343c, roughness: 0.42, metalness: 0.55, envMapIntensity: 0.7 });
  const glassMat   = new THREE.MeshStandardMaterial({
    color: 0xdaf0ff,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: 0.26,
    envMapIntensity: 1.3,
  });

  // 1. Floor (tiled Konbini interior) + seamless entrance mat + corner sidewalk plaza apron
  const tileTex = makeFloorTileTexture();
  tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping;
  tileTex.repeat.set(4.5, 4.5);
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(W, 0.06, D),
    new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.32, metalness: 0.05, envMapIntensity: 0.55 }),
  );
  floor.position.set(0, 0.03, 0);
  floor.receiveShadow = true;
  root.add(floor);

  const entryMat = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.015, 0.9),
    new THREE.MeshStandardMaterial({ color: 0x2a3532, roughness: 0.92 }),
  );
  entryMat.position.set(0, 0.065, D * 0.5 - 0.55);
  root.add(entryMat);

  // Sidewalk pad right outside the Konbini entrance (tactile paving + clean concrete curb)
  const sidewalk = new THREE.Mesh(
    new THREE.BoxGeometry(W + 1.6, 0.04, 3.2),
    new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.82, envMapIntensity: 0.35 }),
  );
  sidewalk.position.set(0, 0.015, D * 0.5 + 1.6);
  sidewalk.receiveShadow = true;
  root.add(sidewalk);

  // Iconic Japanese yellow tactile braille blocks (点字ブロック) leading to the door
  const braille = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.012, 2.4),
    new THREE.MeshStandardMaterial({ color: 0xd9b329, roughness: 0.72 }),
  );
  braille.position.set(0, 0.038, D * 0.5 + 1.45);
  root.add(braille);

  // 2. Back, Left, Right Solid Walls + Roof Slab + Glowing Fascia Signboard
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.16), wallInMat);
  backWall.position.set(0, H * 0.5, -D * 0.5);
  backWall.castShadow = true; backWall.receiveShadow = true;
  root.add(backWall);

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, H, D), wallOutMat);
  leftWall.position.set(-W * 0.5, H * 0.5, 0);
  leftWall.castShadow = true; leftWall.receiveShadow = true;
  root.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, H, D), wallOutMat);
  rightWall.position.set(W * 0.5, H * 0.5, 0);
  rightWall.castShadow = true; rightWall.receiveShadow = true;
  root.add(rightWall);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 0.35, 0.24, D + 0.55), wallOutMat);
  roof.position.set(0, H + 0.1, 0.18);
  roof.castShadow = true; roof.receiveShadow = true;
  root.add(roof);

  // Glowing 24H Konbini Fascia Signboard across front overhang
  const fasciaTex = makeFasciaTexture();
  const fasciaMat = new THREE.MeshStandardMaterial({
    map: fasciaTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: fasciaTex,
    emissiveIntensity: 1.55,
    roughness: 0.22,
    envMapIntensity: 0.8,
  });
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(W + 0.36, 0.72, 0.18), fasciaMat);
  fascia.position.set(0, H - 0.18, D * 0.5 + 0.38);
  root.add(fascia);

  // 3. Front Glass Storefront Panels (Left & Right of 1.9m doorway) + Automatic Sliding Doors
  const decalTex = makeWindowDecalTexture();
  const decalMat = new THREE.MeshStandardMaterial({
    map: decalTex,
    transparent: true,
    roughness: 0.3,
    depthWrite: false,
  });
  const sideW = (W - 1.9) * 0.5; // 1.75m each side
  for (const sx of [-1, 1]) {
    const cx = sx * (0.95 + sideW * 0.5);
    const baseKick = new THREE.Mesh(new THREE.BoxGeometry(sideW, 0.38, 0.12), trimMat);
    baseKick.position.set(cx, 0.19, D * 0.5);
    root.add(baseKick);

    const winPane = new THREE.Mesh(new THREE.BoxGeometry(sideW - 0.08, 2.28, 0.04), glassMat);
    winPane.position.set(cx, 0.38 + 1.14, D * 0.5);
    root.add(winPane);

    const decal = new THREE.Mesh(new THREE.PlaneGeometry(sideW - 0.1, 1.4), decalMat);
    decal.position.set(cx, 1.35, D * 0.5 + 0.03);
    root.add(decal);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, H - 0.4, 0.12), trimMat);
    post.position.set(sx * 0.98, (H - 0.4) * 0.5, D * 0.5);
    root.add(post);
  }
  // Doorway transom frame above sliding door
  const transom = new THREE.Mesh(new THREE.BoxGeometry(W, 0.52, 0.12), trimMat);
  transom.position.set(0, 2.74, D * 0.5);
  root.add(transom);

  // Automatic Sliding Glass Doors (Left & Right leaves)
  const makeDoorLeaf = (sx) => {
    const leaf = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.92, 2.36, 0.04), glassMat);
    pane.position.y = 1.22;
    leaf.add(pane);
    const frameBot = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.12, 0.06), trimMat);
    frameBot.position.y = 0.09;
    leaf.add(frameBot);
    const frameSide = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.38, 0.06), trimMat);
    frameSide.position.set(-sx * 0.44, 1.22, 0);
    leaf.add(frameSide);
    const sticker = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.06, 0.046), new THREE.MeshStandardMaterial({ color: 0x0e9f5c, roughness: 0.4 }));
    sticker.position.y = 1.25;
    leaf.add(sticker);
    leaf.position.set(sx * 0.47, 0.03, D * 0.5 - 0.04);
    root.add(leaf);
    return leaf;
  };
  const leftDoor = makeDoorLeaf(-1);
  const rightDoor = makeDoorLeaf(1);

  // 4. Bright Konbini Ceiling LED Panels & Real Interior Lights
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xfff8ee),
    emissiveIntensity: 2.2,
  });
  for (const lz of [-1.2, 1.0]) {
    for (const lx of [-1.25, 1.25]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.04, 0.24), ledMat);
      panel.position.set(lx, H - 0.06, lz);
      root.add(panel);
    }
  }
  const intLightA = new THREE.PointLight(0xfff5e4, 7.5, 9.5, 1.6);
  intLightA.position.set(0.0, 2.85, 0.3);
  root.add(intLightA);

  const intLightB = new THREE.PointLight(0xeef6ff, 5.2, 7.5, 1.7);
  intLightB.position.set(0.0, 2.65, -1.6);
  root.add(intLightB);

  // 5. Glowing Back-Wall Beverage Cooler (ドリンク冷蔵ケース)
  const coolerTex = makeCoolerTexture();
  const coolerMat = new THREE.MeshStandardMaterial({
    map: coolerTex,
    emissive: new THREE.Color(0xfffef8),
    emissiveMap: coolerTex,
    emissiveIntensity: 0.85,
    roughness: 0.16,
    envMapIntensity: 0.9,
  });
  const cooler = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.15, 0.62), [
    trimMat, trimMat, trimMat, trimMat, coolerMat, trimMat,
  ]);
  cooler.position.set(0.85, 1.12, -D * 0.5 + 0.42);
  cooler.castShadow = true;
  root.add(cooler);

  // 6. Central Snack / Bento Gondola Shelf (walkable on all sides!)
  const shelfTex = makeShelfTexture();
  const shelfMat = new THREE.MeshStandardMaterial({ map: shelfTex, roughness: 0.55 });
  const gondola = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.38, 2.1), [
    shelfMat, shelfMat, wallInMat, wallInMat, trimMat, trimMat,
  ]);
  gondola.position.set(1.25, 0.72, 0.55);
  gondola.castShadow = true; gondola.receiveShadow = true;
  root.add(gondola);

  // Window-side Magazine Rack (雑誌コーナー)
  const magRack = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.15, 0.36), [
    trimMat, trimMat, trimMat, trimMat, trimMat, shelfMat,
  ]);
  magRack.position.set(1.85, 0.60, D * 0.5 - 0.32);
  root.add(magRack);

  // 7. Checkout Counter (レジカウンター) on Left Side (-X) + POS + Hot Snack Warmer + Clerk NPC!
  const counterMat = new THREE.MeshStandardMaterial({ color: 0xe9e6de, roughness: 0.48 });
  const counterTopMat = new THREE.MeshStandardMaterial({ color: 0xd4cfc4, roughness: 0.32, metalness: 0.05 });
  const counter = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.92, 2.55), counterMat);
  counter.position.set(-1.35, 0.49, -0.35);
  counter.castShadow = true; counter.receiveShadow = true;
  root.add(counter);

  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.06, 2.62), counterTopMat);
  counterTop.position.set(-1.35, 0.96, -0.35);
  root.add(counterTop);

  // POS Register Screen
  const posBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.38), trimMat);
  posBody.position.set(-1.35, 1.05, -0.45);
  root.add(posBody);
  const posScreen = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.24, 0.32),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.9, roughness: 0.2 }),
  );
  posScreen.position.set(-1.26, 1.24, -0.45);
  posScreen.rotation.z = -0.18;
  root.add(posScreen);

  // Glowing Amber Hot-Snack Glass Warmer (からあげクン & 肉まん!)
  const warmerGlass = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.42, 0.56),
    new THREE.MeshStandardMaterial({ color: 0xffe4b0, emissive: 0xffa83c, emissiveIntensity: 0.72, transparent: true, opacity: 0.78, roughness: 0.15 }),
  );
  warmerGlass.position.set(-1.32, 1.20, 0.32);
  root.add(warmerGlass);

  // Konbini Clerk NPC standing behind counter facing +X (toward customers!)
  const clerk = buildClerkNPC();
  clerk.root.position.set(-2.02, 0.06, -0.35);
  clerk.root.rotation.y = Math.PI * 0.5;
  root.add(clerk.root);

  // World-space helper transforms
  const _invMat = new THREE.Matrix4();
  const _localP = new THREE.Vector3();
  const _worldDoor = new THREE.Vector3();
  const _worldClerk = new THREE.Vector3();

  let doorOpenAmount = 0;
  let doorWasOpen = false;

  // 2D local-space AABB wall/fixture collision so player walks smoothly through doorway & around shelves!
  function resolveCollision(worldPos, radius = 0.34) {
    root.updateMatrixWorld();
    _invMat.copy(root.matrixWorld).invert();
    _localP.copy(worldPos).applyMatrix4(_invMat);

    // Quick reject if far outside Konbini footprint
    if (_localP.x < -W * 0.5 - 1.0 || _localP.x > W * 0.5 + 1.0 || _localP.z < -D * 0.5 - 1.0 || _localP.z > D * 0.5 + 1.0) {
      return worldPos;
    }

    const boxes = [
      // Back wall + cooler
      { minX: -W * 0.5 - 0.2, maxX: W * 0.5 + 0.2, minZ: -D * 0.5 - 0.2, maxZ: -D * 0.5 + 0.72 },
      // Left wall
      { minX: -W * 0.5 - 0.2, maxX: -W * 0.5 + 0.16, minZ: -D * 0.5, maxZ: D * 0.5 },
      // Right wall
      { minX: W * 0.5 - 0.16, maxX: W * 0.5 + 0.2, minZ: -D * 0.5, maxZ: D * 0.5 },
      // Front wall LEFT of doorway (x in [-2.7, -0.92])
      { minX: -W * 0.5, maxX: -0.92, minZ: D * 0.5 - 0.16, maxZ: D * 0.5 + 0.16 },
      // Front wall RIGHT of doorway (x in [+0.92, +2.7])
      { minX: 0.92, maxX: W * 0.5, minZ: D * 0.5 - 0.16, maxZ: D * 0.5 + 0.16 },
      // Checkout counter (keep customer on +X side of counter!)
      { minX: -W * 0.5, maxX: -0.92, minZ: -1.68, maxZ: 0.96 },
      // Center snack gondola
      { minX: 0.88, maxX: 1.62, minZ: -0.52, maxZ: 1.62 },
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
            // Inside box: push out along shortest axis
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
    _worldClerk.set(-0.68, 0, -0.25).applyMatrix4(root.matrixWorld);
    _invMat.copy(root.matrixWorld).invert();
    _localP.copy(worldPos).applyMatrix4(_invMat);

    const doorDist = Math.hypot(worldPos.x - _worldDoor.x, worldPos.z - _worldDoor.z);
    const clerkDist = Math.hypot(worldPos.x - _worldClerk.x, worldPos.z - _worldClerk.z);
    const inside = Math.abs(_localP.x) < W * 0.5 && Math.abs(_localP.z) < D * 0.5;
    return { doorDist, clerkDist, inside, nearClerk: inside && clerkDist < 2.35 };
  }

  function update(dt, elapsed, playerPos) {
    const status = getPlayerStatus(playerPos);
    const wantOpen = status.doorDist < 2.7;
    if (wantOpen && !doorWasOpen) {
      doorWasOpen = true;
      if (onDoorOpen) onDoorOpen();
    } else if (!wantOpen && status.doorDist > 3.2) {
      doorWasOpen = false;
    }

    const targetOpen = wantOpen ? 1.0 : 0.0;
    doorOpenAmount += (targetOpen - doorOpenAmount) * Math.min(1, dt * 6.5);
    leftDoor.position.x = -0.47 - doorOpenAmount * 0.84;
    rightDoor.position.x = 0.47 + doorOpenAmount * 0.84;

    clerk.update(dt, elapsed, status.nearClerk);
    return status;
  }

  function getEntrancePose() {
    root.updateMatrixWorld();
    const pos = new THREE.Vector3(0, 0, D * 0.5 + 2.35).applyMatrix4(root.matrixWorld);
    const look = new THREE.Vector3(0, 1.4, 0).applyMatrix4(root.matrixWorld);
    return { pos, look };
  }

  return {
    root,
    update,
    resolveCollision,
    getPlayerStatus,
    getEntrancePose,
    triggerClerkBow: () => clerk.triggerBow(),
  };
}
