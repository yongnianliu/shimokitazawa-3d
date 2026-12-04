import * as THREE from 'three';

/* =========================================================
 *  下北沢 古着セレクトショップ「FURUGI」— 可进入的服装店 + 试衣间
 *  纯程序化 (零额外 GLB / 极低 iOS 显存)：实例化衣架服装、人台、鞋墙、
 *  收银台、全身镜、带布帘的试衣间。
 *
 *  本地坐标: X ∈ [-3.5, 3.5], Z ∈ [-3.1, +3.1]，入口在 +Z (店门开口 X ∈ [-0.95, 0.95])
 * ========================================================= */

const W = 7.0;
const D = 6.2;
const H = 3.0;
const BOOTH_Z = -1.0; // 试衣间中心 (本地 Z)

/* ---------- 画布纹理 ---------- */
function canvasTex(w, h, draw, { repeat = null, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function woodFloorTex() {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rng(7);
    const rows = 8;
    const rh = h / rows;
    for (let i = 0; i < rows; i++) {
      let x = -r() * 200;
      while (x < w) {
        const len = 180 + r() * 220;
        const l = 52 + r() * 10;
        g.fillStyle = `hsl(${28 + r() * 6}, ${38 + r() * 10}%, ${l}%)`;
        g.fillRect(x, i * rh, len, rh);
        // 木纹
        g.strokeStyle = 'rgba(90,55,28,0.16)';
        g.lineWidth = 1;
        for (let k = 0; k < 4; k++) {
          const yy = i * rh + 6 + r() * (rh - 12);
          g.beginPath();
          g.moveTo(x, yy);
          g.bezierCurveTo(x + len * 0.3, yy + (r() - 0.5) * 5, x + len * 0.6, yy + (r() - 0.5) * 5, x + len, yy);
          g.stroke();
        }
        g.fillStyle = 'rgba(60,35,18,0.55)';
        g.fillRect(x, i * rh, 1.5, rh);
        x += len;
      }
      g.fillStyle = 'rgba(60,35,18,0.5)';
      g.fillRect(0, i * rh, w, 1.5);
    }
  }, { repeat: [2.9, 5.5] });
}

function plasterTex(base = '#f1ece4') {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    const r = rng(11);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '120,105,90'},${0.025 + r() * 0.04})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3);
    }
  }, { repeat: [3, 1.2] });
}

function signTex(line1, line2, { bg = '#14161c', fg = '#f4efe6', accent = '#ff9a3c' } = {}) {
  return canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = accent;
    g.lineWidth = 5;
    g.strokeRect(14, 14, w - 28, h - 28);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = fg;
    g.font = '700 118px "Zen Kaku Gothic New", "Hiragino Sans", "Noto Sans SC", sans-serif';
    g.fillText(line1, w / 2, h * 0.42);
    g.fillStyle = accent;
    g.font = '500 44px "Zen Kaku Gothic New", "Hiragino Sans", "Noto Sans SC", sans-serif';
    g.fillText(line2, w / 2, h * 0.80);
  });
}

function curtainTex() {
  return canvasTex(256, 256, (g, w, h) => {
    for (let i = 0; i < 16; i++) {
      g.fillStyle = i % 2 ? '#2b4a6b' : '#35597f';
      g.fillRect(i * (w / 16), 0, w / 16, h);
    }
    const grad = g.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i <= 8; i++) grad.addColorStop(i / 8, i % 2 ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.08)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
}

function louverTex() {
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#b98d5c';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 12) {
      g.fillStyle = 'rgba(70,40,18,0.35)';
      g.fillRect(0, y, w, 3);
      g.fillStyle = 'rgba(255,230,190,0.14)';
      g.fillRect(0, y + 3, w, 2);
    }
  }, { repeat: [1, 1] });
}

/* ---------- 服装剪影 ---------- */
function mirrorPts(half) {
  // half: [x,y] 右半边 (从颈到下摆); 返回完整闭合轮廓
  const right = half.slice();
  const left = half.slice().reverse().map(([x, y]) => [-x, y]);
  return right.concat(left);
}

function garmentGeom(kind) {
  const sh = new THREE.Shape();
  let half;
  if (kind === 'tee') {
    half = [[0.07, 0], [0.22, -0.05], [0.40, -0.17], [0.34, -0.28], [0.22, -0.21], [0.22, -0.68]];
  } else if (kind === 'long') {
    half = [[0.07, 0], [0.21, -0.04], [0.28, -0.10], [0.34, -0.62], [0.26, -0.64], [0.21, -0.24], [0.21, -0.74]];
  } else if (kind === 'dress') {
    half = [[0.07, 0], [0.15, -0.04], [0.17, -0.32], [0.31, -0.98]];
  } else { // pants
    half = [[0.20, 0], [0.20, -0.14], [0.24, -0.92], [0.04, -0.92], [0.0, -0.34]];
    const pts = mirrorPts(half.slice(0, -1));
    sh.moveTo(-0.2, 0);
    sh.lineTo(0.2, 0);
    for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    sh.lineTo(0, -0.34);
    sh.closePath();
    return new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: false });
  }
  const pts = mirrorPts(half);
  sh.moveTo(-0.07, 0);
  sh.quadraticCurveTo(0, -0.075, 0.07, 0);
  for (const [x, y] of pts) sh.lineTo(x, y);
  sh.closePath();
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: false });
  geo.translate(0, 0, -0.015);
  return geo;
}

const PALETTE = [
  0xf3efe6, 0x20232b, 0x44546a, 0xa7b9cf, 0xd9c2a0, 0x8a5a44, 0xb3433f, 0x6e7f5d,
  0xe5b9c4, 0x3a3f5a, 0xcfa83f, 0x7b2e45, 0x9aa3a8, 0x55806f, 0xe9d8b5, 0xd96d3c,
];

export function createClothingStore({ position, rotationY = 0, onDoorOpen = null }) {
  const root = new THREE.Group();
  root.name = 'ClothingStore';
  root.position.copy(position);
  root.rotation.y = rotationY;

  const shared = {
    wall: new THREE.MeshStandardMaterial({ map: plasterTex('#f2ede5'), roughness: 0.92, envMapIntensity: 0.25 }),
    outer: new THREE.MeshStandardMaterial({ map: plasterTex('#8d7f72'), roughness: 0.95, envMapIntensity: 0.3 }),
    floor: new THREE.MeshStandardMaterial({ map: woodFloorTex(), roughness: 0.55, envMapIntensity: 0.5 }),
    ceiling: new THREE.MeshStandardMaterial({ color: 0xf6f4ef, emissive: 0xfff0dc, emissiveIntensity: 0.32, roughness: 0.95, envMapIntensity: 0.15 }),
    black: new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.5, metalness: 0.4, envMapIntensity: 0.6 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.18, metalness: 1.0, envMapIntensity: 1.1 }),
    wood: new THREE.MeshStandardMaterial({ color: 0xb98d5c, roughness: 0.6, envMapIntensity: 0.4 }),
    darkWood: new THREE.MeshStandardMaterial({ color: 0x4a3425, roughness: 0.55, envMapIntensity: 0.4 }),
    mannequin: new THREE.MeshStandardMaterial({ color: 0xece8e1, roughness: 0.45, envMapIntensity: 0.6 }),
    glass: new THREE.MeshStandardMaterial({
      color: 0xdfeaf2, roughness: 0.05, metalness: 0.0, transparent: true, opacity: 0.16,
      depthWrite: false, envMapIntensity: 1.4,
    }),
    mirror: new THREE.MeshStandardMaterial({ color: 0xe6edf4, roughness: 0.03, metalness: 1.0, envMapIntensity: 1.6 }),
    led: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4de, emissiveIntensity: 2.2, roughness: 0.4 }),
    rug: new THREE.MeshStandardMaterial({ color: 0xcfc5b4, roughness: 0.95, envMapIntensity: 0.2 }),
    cloth: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.3 }),
  };

  function box(w, h, d, mat, x, y, z, parent = root, shadow = false) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  /* ----- 地面 / 墙体 / 天花 ----- */
  box(W, 0.04, D, shared.floor, 0, -0.02, 0);
  box(W + 0.4, 0.2, D + 0.4, shared.ceiling, 0, H + 0.1, 0, root, true);   // 屋顶板
  box(W, 0.04, D, shared.ceiling, 0, H, 0);                                // 天花
  // 后墙 / 左墙 / 右墙 (内白外灰褐)
  box(W + 0.4, H + 0.2, 0.16, shared.wall, 0, H / 2, -D / 2 - 0.08, root, true);
  box(0.16, H + 0.2, D + 0.16, shared.wall, -W / 2 - 0.08, H / 2, 0, root, true);
  box(0.16, H + 0.2, D + 0.16, shared.wall, W / 2 + 0.08, H / 2, 0, root, true);
  box(W + 0.4, H + 0.2, 0.03, shared.outer, 0, H / 2, -D / 2 - 0.175);
  box(0.03, H + 0.2, D + 0.2, shared.outer, -W / 2 - 0.175, H / 2, 0);
  box(0.03, H + 0.2, D + 0.2, shared.outer, W / 2 + 0.175, H / 2, 0);

  /* ----- 玻璃橱窗正面 (入口开口 X ∈ [-0.95, 0.95]) ----- */
  const fz = D / 2;
  const glassH = 2.45;
  for (const [x0, x1] of [[-W / 2, -0.95], [0.95, W / 2]]) {
    const gw = x1 - x0;
    const g = new THREE.Mesh(new THREE.PlaneGeometry(gw, glassH), shared.glass);
    g.position.set((x0 + x1) / 2, glassH / 2 + 0.04, fz);
    g.renderOrder = 3;
    root.add(g);
    box(gw, 0.05, 0.1, shared.black, (x0 + x1) / 2, 0.06, fz);                   // 下框
    box(gw, 0.06, 0.1, shared.black, (x0 + x1) / 2, glassH + 0.04, fz);          // 上框
    const n = Math.round(gw / 1.25);
    for (let i = 0; i <= n; i++) box(0.06, glassH, 0.1, shared.black, x0 + (gw * i) / n, glassH / 2 + 0.04, fz);
    box(gw, 0.5, 0.12, shared.darkWood, (x0 + x1) / 2, 0.29, fz - 0.02);        // 橱窗台下裙板
  }
  // 门楣招牌带
  box(W + 0.4, H - glassH - 0.04, 0.2, shared.black, 0, glassH + 0.04 + (H - glassH - 0.04) / 2, fz, root, true);
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex('FURUGI', '古着 · セレクトショップ  下北沢'),
    emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.6,
  });
  signMat.emissiveMap = signMat.map;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 0.5), signMat);
  sign.position.set(0, 2.78, fz + 0.106);
  root.add(sign);
  // 竖挂招牌
  const bladeMat = new THREE.MeshStandardMaterial({
    map: signTex('古着', 'VINTAGE', { bg: '#7b2e45', accent: '#ffd6a0' }),
    emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.6,
  });
  bladeMat.emissiveMap = bladeMat.map;
  const blade = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), bladeMat);
  blade.position.set(W / 2 + 0.22, 2.35, fz + 0.15);
  blade.rotation.y = 0.0;
  root.add(blade);
  box(0.46, 0.46, 0.03, shared.black, W / 2 + 0.22, 2.35, fz + 0.13);

  /* ----- 灯光 ----- */
  const lights = [];
  for (const [x, z, i] of [[-1.7, 1.3, 5.0], [1.7, 1.3, 5.0], [-1.7, -1.4, 4.6], [1.9, -1.4, 4.6]]) {
    const pl = new THREE.PointLight(0xfff0dc, i, 8.5, 1.5);
    pl.position.set(x, 2.8, z);
    root.add(pl);
    lights.push(pl);
    box(1.0, 0.03, 0.34, shared.led, x, H - 0.03, z);
  }
  const boothLight = new THREE.PointLight(0xfff6ea, 0.0, 6.0, 1.4);
  boothLight.position.set(0.0, 2.35, BOOTH_Z + 1.3);
  root.add(boothLight);

  /* ----- 挂衣杆 + 实例化服装 ----- */
  const rails = [
    // [x0,z0, x1,z1, nx,nz, y]  (n = 朝向走道的单位法线)
    { a: [-3.12, -2.6], b: [-3.12, 0.55], n: [1, 0], y: 1.74 },
    { a: [-3.0, -2.92], b: [-1.3, -2.92], n: [0, 1], y: 1.74 },
    { a: [1.3, -2.92], b: [3.0, -2.92], n: [0, 1], y: 1.74 },
    { a: [3.12, -2.6], b: [3.12, -1.0], n: [-1, 0], y: 1.74 },
  ];
  const kinds = ['tee', 'long', 'dress', 'pants', 'tee', 'long'];
  const buckets = { tee: [], long: [], dress: [], pants: [] };
  const hangerMats = [];
  const rand = rng(23);
  const dummy = new THREE.Object3D();
  const ANGLE = 62 * Math.PI / 180;

  for (const rl of rails) {
    const dx = rl.b[0] - rl.a[0], dz = rl.b[1] - rl.a[1];
    const len = Math.hypot(dx, dz);
    const rx = dx / len, rz = dz / len;
    // 杆
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len, 10), shared.chrome);
    rod.position.set((rl.a[0] + rl.b[0]) / 2, rl.y + 0.02, (rl.a[1] + rl.b[1]) / 2);
    rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(rx, 0, rz));
    root.add(rod);
    // 支架
    for (const t of [0.04, 0.5, 0.96]) {
      const bx = rl.a[0] + dx * t, bz = rl.a[1] + dz * t;
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.26, 8), shared.chrome);
      arm.position.set(bx - rl.n[0] * 0.13, rl.y + 0.02, bz - rl.n[1] * 0.13);
      arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(rl.n[0], 0, rl.n[1]));
      root.add(arm);
    }
    // 衣服
    const spacing = 0.19;
    const count = Math.floor(len / spacing);
    // 衣物局部 X 轴 = 法线*sin(a) + 杆向*cos(a)
    const tx = rl.n[0] * Math.sin(ANGLE) + rx * Math.cos(ANGLE);
    const tz = rl.n[1] * Math.sin(ANGLE) + rz * Math.cos(ANGLE);
    const phi = Math.atan2(-tz, tx);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const kind = kinds[Math.floor(rand() * kinds.length)];
      buckets[kind].push({
        x: rl.a[0] + dx * t, y: rl.y - 0.02, z: rl.a[1] + dz * t,
        phi: phi + (rand() - 0.5) * 0.12,
        s: 0.84 + rand() * 0.16,
        c: PALETTE[Math.floor(rand() * PALETTE.length)],
      });
    }
  }
  const tmpC = new THREE.Color();
  const garmentMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, envMapIntensity: 0.3 });
  let hangerCount = 0;
  for (const k of Object.keys(buckets)) hangerCount += buckets[k].length;
  const hangerGeo = new THREE.BoxGeometry(0.34, 0.012, 0.012);
  const hangers = new THREE.InstancedMesh(hangerGeo, shared.chrome, hangerCount);
  let hi = 0;
  for (const k of Object.keys(buckets)) {
    const arr = buckets[k];
    if (!arr.length) continue;
    const im = new THREE.InstancedMesh(garmentGeom(k), garmentMat, arr.length);
    im.frustumCulled = false;
    arr.forEach((g, i) => {
      dummy.position.set(g.x, g.y - 0.015, g.z);
      dummy.rotation.set(0, g.phi, 0);
      dummy.scale.setScalar(g.s);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      im.setColorAt(i, tmpC.setHex(g.c));
      dummy.position.set(g.x, g.y, g.z);
      dummy.scale.set(g.s, 1, 1);
      dummy.updateMatrix();
      hangers.setMatrixAt(hi++, dummy.matrix);
    });
    im.instanceColor.needsUpdate = true;
    root.add(im);
  }
  hangers.frustumCulled = false;
  root.add(hangers);

  /* ----- 折叠衣物堆 (实例化) ----- */
  const stackPlaces = [];
  const addStacks = (cx, cz, nx, nz, step, y, count, w = 0.36, dd = 0.30) => {
    for (let i = 0; i < count; i++) {
      const h = 3 + Math.floor(rand() * 4);
      stackPlaces.push({ x: cx + nx * step * i, z: cz + nz * step * i, y, h, w, d: dd });
    }
  };
  // 左墙下层搁板
  box(0.38, 0.04, 3.2, shared.wood, -3.3, 0.42, -1.05);
  box(0.38, 0.1, 3.2, shared.darkWood, -3.3, 0.05, -1.05);
  addStacks(-3.28, -2.5, 0, 1, 0.42, 0.44, 7);
  // 左墙高位搁板
  box(0.34, 0.04, 3.2, shared.wood, -3.31, 2.38, -1.0);
  addStacks(-3.3, -2.5, 0, 1, 0.42, 2.4, 7);
  // 圆桌陈列
  for (const [tx, tz] of [[-1.55, 0.6], [1.55, 0.7]]) {
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.05, 28), shared.darkWood);
    top.position.set(tx, 0.82, tz);
    top.receiveShadow = true;
    root.add(top);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.8, 12), shared.black);
    leg.position.set(tx, 0.42, tz);
    root.add(leg);
    addStacks(tx - 0.25, tz - 0.2, 1, 0, 0.5, 0.845, 2, 0.34, 0.28);
    addStacks(tx - 0.25, tz + 0.2, 1, 0, 0.5, 0.845, 2, 0.34, 0.28);
  }
  {
    const stackGeo = new THREE.BoxGeometry(1, 0.045, 1);
    let total = 0;
    for (const s of stackPlaces) total += s.h;
    const stacks = new THREE.InstancedMesh(stackGeo, garmentMat, total);
    stacks.frustumCulled = false;
    let si = 0;
    for (const s of stackPlaces) {
      const c = PALETTE[Math.floor(rand() * PALETTE.length)];
      for (let k = 0; k < s.h; k++) {
        dummy.position.set(s.x + (rand() - 0.5) * 0.015, s.y + 0.024 + k * 0.047, s.z + (rand() - 0.5) * 0.015);
        dummy.rotation.set(0, s.w > 0.35 && s.d < 0.3 ? 0 : (rand() - 0.5) * 0.05, 0);
        dummy.scale.set(s.w, 1, s.d);
        dummy.updateMatrix();
        stacks.setMatrixAt(si, dummy.matrix);
        stacks.setColorAt(si, tmpC.setHex(rand() > 0.6 ? c : PALETTE[Math.floor(rand() * PALETTE.length)]));
        si++;
      }
    }
    stacks.instanceColor.needsUpdate = true;
    root.add(stacks);
  }

  /* ----- 鞋墙 (右墙) ----- */
  const shoeShelfYs = [0.38, 0.78, 1.18, 1.58];
  for (const y of shoeShelfYs) box(0.32, 0.03, 5.0, shared.wood, W / 2 - 0.22, y, 0.0);
  box(0.03, 1.6, 5.0, shared.darkWood, W / 2 - 0.04, 0.82, 0.0);
  for (let i = 0; i <= 4; i++) box(0.34, 1.62, 0.03, shared.darkWood, W / 2 - 0.22, 0.82, -2.5 + i * 1.25);
  {
    const shoeColors = [0xf2efe8, 0x15161a, 0xb3122a, 0xd9c2a0, 0x2b3a5a, 0x7a5a3c, 0xe5b9c4, 0xf5f5f5];
    const per = 17;
    const shoeGeo = new THREE.CapsuleGeometry(0.046, 0.17, 4, 10);
    shoeGeo.rotateZ(Math.PI / 2);   // 沿 X 轴
    shoeGeo.scale(1, 0.85, 1);
    const shoes = new THREE.InstancedMesh(shoeGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, envMapIntensity: 0.5 }), shoeShelfYs.length * per * 2);
    shoes.frustumCulled = false;
    let n = 0;
    shoeShelfYs.forEach((y, row) => {
      for (let i = 0; i < per; i++) {
        const z = -2.35 + i * 0.28;
        const col = shoeColors[Math.floor(rand() * shoeColors.length)];
        for (const dz of [-0.065, 0.065]) {
          dummy.position.set(W / 2 - 0.22, y + 0.06, z + dz);
          dummy.rotation.set(0, -Math.PI / 2 * 0 + (rand() - 0.5) * 0.12 + Math.PI, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          shoes.setMatrixAt(n, dummy.matrix);
          shoes.setColorAt(n, tmpC.setHex(col));
          n++;
        }
      }
    });
    shoes.count = n;
    shoes.instanceColor.needsUpdate = true;
    root.add(shoes);
  }

  /* ----- 收银台 (左前) ----- */
  {
    const cx = -2.95, cz = 1.85;
    box(1.1, 0.95, 1.7, shared.darkWood, cx, 0.5, cz, root, true);
    box(1.16, 0.05, 1.76, shared.wood, cx, 1.0, cz);
    box(0.34, 0.26, 0.28, shared.black, cx + 0.05, 1.16, cz - 0.3);      // POS
    const screen = box(0.30, 0.2, 0.02, new THREE.MeshStandardMaterial({ color: 0x9ed0ff, emissive: 0x4a90d0, emissiveIntensity: 0.8 }), cx + 0.2, 1.3, cz - 0.3);
    screen.rotation.y = Math.PI / 2 + 0.25;
    for (let i = 0; i < 4; i++) {
      const bag = box(0.24, 0.3 - i * 0.02, 0.08, new THREE.MeshStandardMaterial({ color: i % 2 ? 0x15161a : 0xf3efe6, roughness: 0.7 }), cx + 0.1, 1.17, cz + 0.2 + i * 0.1);
      bag.rotation.y = Math.PI / 2;
    }
    const cnt = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.2), new THREE.MeshStandardMaterial({ map: signTex('お会計', 'CASHIER', { accent: '#ffd6a0' }), roughness: 0.6 }));
    cnt.position.set(cx + 0.552, 0.62, cz);
    cnt.rotation.y = Math.PI / 2;
    root.add(cnt);
  }

  /* ----- 人台 ----- */
  function addMannequin(x, z, ry, topColor, botColor, kind) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.025, 24), shared.black);
    base.position.y = 0.0125 + 0.04;
    g.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.82, 8), shared.chrome);
    pole.position.y = 0.46;
    g.add(pole);
    // 躯干 (Lathe)
    const torso = new THREE.LatheGeometry([
      new THREE.Vector2(0.001, 0.0), new THREE.Vector2(0.115, 0.02), new THREE.Vector2(0.15, 0.12),
      new THREE.Vector2(0.125, 0.26), new THREE.Vector2(0.145, 0.42), new THREE.Vector2(0.17, 0.52),
      new THREE.Vector2(0.075, 0.58), new THREE.Vector2(0.001, 0.6),
    ], 22);
    const body = new THREE.Mesh(torso, shared.mannequin);
    body.position.y = 0.86;
    g.add(body);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.1, 12), shared.mannequin);
    neck.position.y = 1.5;
    g.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 14), shared.mannequin);
    head.scale.set(0.9, 1.15, 0.95);
    head.position.y = 1.64;
    g.add(head);
    // 上衣 (略大的 Lathe)
    const topMat = new THREE.MeshStandardMaterial({ color: topColor, roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.3 });
    const top = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(0.14, 0.0), new THREE.Vector2(0.162, 0.1), new THREE.Vector2(0.146, 0.26),
      new THREE.Vector2(0.162, 0.42), new THREE.Vector2(0.186, 0.52), new THREE.Vector2(0.09, 0.575),
    ], 22), topMat);
    top.position.y = 0.88 + (kind === 'dress' ? -0.05 : 0);
    g.add(top);
    for (const sx of [-1, 1]) {
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.045, 0.3, 12), topMat);
      sleeve.position.set(sx * 0.215, 1.32, 0);
      sleeve.rotation.z = sx * 0.28;
      g.add(sleeve);
    }
    // 下装
    const botMat = new THREE.MeshStandardMaterial({ color: botColor, roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.3 });
    const bottom = kind === 'dress'
      ? new THREE.Mesh(new THREE.ConeGeometry(0.30, 0.55, 24, 1, true), topMat)
      : new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.52, 22, 1, true), botMat);
    bottom.position.y = kind === 'dress' ? 0.62 : 0.58;
    g.add(bottom);
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    root.add(g);
  }
  addMannequin(-1.55, 2.35, 0.25, 0xf3efe6, 0x20232b, 'pants');
  addMannequin(1.55, 2.4, -0.3, 0xe5b9c4, 0x44546a, 'dress');
  addMannequin(2.35, 2.3, -0.5, 0x44546a, 0xd9c2a0, 'pants');

  /* ----- 试衣间 ----- */
  const booth = new THREE.Group();
  booth.name = 'FittingRoomWalls';
  root.add(booth);
  const louver = new THREE.MeshStandardMaterial({ map: louverTex(), roughness: 0.65, envMapIntensity: 0.35 });
  const bw = 0.95;      // 半宽
  const bz0 = BOOTH_Z - 0.9, bz1 = BOOTH_Z + 0.9;
  box(0.08, 2.2, bz1 - bz0, louver, -bw, 1.1, BOOTH_Z, booth, true);
  box(0.08, 2.2, bz1 - bz0, louver, bw, 1.1, BOOTH_Z, booth, true);
  box(bw * 2, 2.2, 0.08, louver, 0, 1.1, bz0, booth, true);
  box(bw * 2 + 0.08, 0.1, bz1 - bz0 + 0.08, shared.darkWood, 0, 2.25, BOOTH_Z, booth);   // 顶框
  {
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.22), new THREE.MeshStandardMaterial({
      map: signTex('試着室', 'FITTING ROOM', { bg: '#1c2b3a', accent: '#9ed0ff' }), emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.6,
    }));
    lab.material.emissiveMap = lab.material.map;
    lab.position.set(0, 2.42, bz1 + 0.042);
    booth.add(lab);
    box(1.06, 0.3, 0.06, shared.black, 0, 2.42, bz1 + 0.0, booth);
  }
  // 布帘 (打开时堆在右侧) + 吊轨
  const curtM = new THREE.MeshStandardMaterial({ map: curtainTex(), roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.25 });
  const curtainR = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 2.1, 6, 1), curtM);
  curtainR.position.set(bw - 0.23, 1.12, bz1 + 0.03);
  const cpos = curtainR.geometry.attributes.position;
  for (let i = 0; i < cpos.count; i++) cpos.setZ(i, Math.sin(cpos.getX(i) * 40) * 0.035);
  curtainR.geometry.computeVertexNormals();
  booth.add(curtainR);
  const curtainL = curtainR.clone();
  curtainL.position.x = -bw + 0.23;
  booth.add(curtainL);
  box(bw * 2, 0.025, 0.025, shared.chrome, 0, 2.18, bz1 + 0.03, booth);

  // 内部 (永远可见): 圆形地毯 + 全身镜 + 凳子 + 挂钩
  const rug = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.012, 40), shared.rug);
  rug.position.set(0, 0.006, BOOTH_Z);
  rug.receiveShadow = true;
  root.add(rug);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.012, 8, 56), shared.led);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(0, 0.014, BOOTH_Z);
  root.add(ring);

  const mirrorGroup = new THREE.Group();
  box(0.86, 1.9, 0.05, shared.black, 0, 1.0, bz0 + 0.07, mirrorGroup);
  const mglass = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.8), shared.mirror);
  mglass.position.set(0, 1.0, bz0 + 0.098);
  mirrorGroup.add(mglass);
  root.add(mirrorGroup);
  const mirrorLimitZ = bz0 + 0.3;
  const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.04, 20), shared.darkWood);
  stool.position.set(0.62, 0.46, BOOTH_Z - 0.55);
  root.add(stool);
  const stoolLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 8), shared.chrome);
  stoolLeg.position.set(0.62, 0.23, BOOTH_Z - 0.55);
  root.add(stoolLeg);
  for (const z of [-0.2, 0.15]) box(0.03, 0.03, 0.03, shared.chrome, -bw + 0.07, 1.65, BOOTH_Z + z, root);

  /* ----- 碰撞盒 (本地坐标) ----- */
  const boxes = [
    { minX: -W / 2 - 0.2, maxX: W / 2 + 0.2, minZ: -D / 2 - 0.2, maxZ: -D / 2 + 0.05 },        // 后墙
    { minX: -W / 2 - 0.2, maxX: -W / 2 + 0.05, minZ: -D / 2, maxZ: D / 2 },                     // 左墙
    { minX: W / 2 - 0.05, maxX: W / 2 + 0.2, minZ: -D / 2, maxZ: D / 2 },                       // 右墙
    { minX: -W / 2, maxX: -0.93, minZ: D / 2 - 0.12, maxZ: D / 2 + 0.16 },                     // 橱窗左
    { minX: 0.93, maxX: W / 2, minZ: D / 2 - 0.12, maxZ: D / 2 + 0.16 },                       // 橱窗右
    { minX: -W / 2, maxX: -2.35, minZ: 0.95, maxZ: 2.75 },                                      // 收银台
    { minX: W / 2 - 0.55, maxX: W / 2, minZ: -2.7, maxZ: 2.7 },                                 // 鞋墙
    { minX: -W / 2, maxX: -W / 2 + 0.5, minZ: -2.8, maxZ: 0.7 },                                // 左墙衣架/搁板
    { minX: -bw - 0.06, maxX: -bw + 0.06, minZ: bz0, maxZ: bz1 },                               // 试衣间左板
    { minX: bw - 0.06, maxX: bw + 0.06, minZ: bz0, maxZ: bz1 },                                 // 试衣间右板
    { minX: -bw, maxX: bw, minZ: bz0 - 0.06, maxZ: bz0 + 0.1 },                                 // 试衣间后板
    { minX: -2.1, maxX: -1.0, minZ: 0.05, maxZ: 1.15 },                                         // 圆桌 A
    { minX: 1.0, maxX: 2.1, minZ: 0.15, maxZ: 1.25 },                                           // 圆桌 B
    { minX: -1.78, maxX: -1.32, minZ: 2.12, maxZ: 2.58 },                                       // 人台
    { minX: 1.32, maxX: 1.78, minZ: 2.17, maxZ: 2.63 },
    { minX: 2.12, maxX: 2.58, minZ: 2.07, maxZ: 2.53 },
    { minX: -W / 2, maxX: W / 2, minZ: -1.0, maxZ: -0.9, ignore: true },
  ].filter((b) => !b.ignore);
  // 后墙衣架 (试衣间两侧)
  boxes.push({ minX: -3.2, maxX: -1.2, minZ: -2.95, maxZ: -2.55 });
  boxes.push({ minX: 1.2, maxX: 3.2, minZ: -2.95, maxZ: -2.55 });

  const _inv = new THREE.Matrix4();
  const _lp = new THREE.Vector3();
  const _wp = new THREE.Vector3();

  function resolveCollision(worldPos, radius = 0.34) {
    root.updateMatrixWorld();
    _inv.copy(root.matrixWorld).invert();
    _lp.copy(worldPos).applyMatrix4(_inv);
    if (_lp.x < -W / 2 - 1.2 || _lp.x > W / 2 + 1.2 || _lp.z < -D / 2 - 1.2 || _lp.z > D / 2 + 1.2) return worldPos;
    let lx = _lp.x, lz = _lp.z;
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
    _lp.set(lx, _lp.y, lz).applyMatrix4(root.matrixWorld);
    worldPos.x = _lp.x;
    worldPos.z = _lp.z;
    return worldPos;
  }

  /* ----- 状态 / 交互 ----- */
  let doorWasNear = false;
  let dressing = false;
  let boothGlow = 0;

  function getPlayerStatus(worldPos) {
    root.updateMatrixWorld();
    _inv.copy(root.matrixWorld).invert();
    _lp.copy(worldPos).applyMatrix4(_inv);
    _wp.set(0, 0, D / 2).applyMatrix4(root.matrixWorld);
    const doorDist = Math.hypot(worldPos.x - _wp.x, worldPos.z - _wp.z);
    const inside = Math.abs(_lp.x) < W / 2 && Math.abs(_lp.z) < D / 2;
    const boothDist = Math.hypot(_lp.x, _lp.z - (BOOTH_Z + 0.75));
    return { doorDist, inside, boothDist, nearBooth: inside && boothDist < 1.35 && !dressing };
  }

  function update(dt, elapsed, playerPos) {
    const st = getPlayerStatus(playerPos);
    if (st.doorDist < 2.6 && !doorWasNear) {
      doorWasNear = true;
      if (onDoorOpen) onDoorOpen();
    } else if (st.doorDist > 3.4) {
      doorWasNear = false;
    }
    boothGlow += ((dressing ? 1 : 0) - boothGlow) * Math.min(1, dt * 5);
    boothLight.intensity = boothGlow * 5.5;
    ring.material.emissiveIntensity = 2.2;
    return st;
  }

  function enterDress() {
    dressing = true;
    booth.visible = false;
  }
  function exitDress() {
    dressing = false;
    booth.visible = true;
    mirrorGroup.visible = true;
  }

  const toWorld = (x, y, z) => { root.updateMatrixWorld(); return new THREE.Vector3(x, y, z).applyMatrix4(root.matrixWorld); };

  return {
    root,
    update,
    resolveCollision,
    getPlayerStatus,
    enterDress,
    exitDress,
    isDressing: () => dressing,
    // 试衣台站位 (世界坐标) + 角色朝向 (面向店门/走道方向)
    getBoothStandPos: () => toWorld(0, 0, BOOTH_Z + 0.05),
    getBoothFacingYaw: () => rotationY,
    getBoothFrontPos: () => toWorld(0, 0, BOOTH_Z + 1.25),
    getEntrancePose: () => ({ pos: toWorld(0, 0, D / 2 + 2.45), look: toWorld(0, 1.45, 0) }),
    // 试衣模式相机限位 (本地坐标 → 世界)
    clampCameraToInterior(cam) {
      root.updateMatrixWorld();
      _inv.copy(root.matrixWorld).invert();
      _lp.copy(cam).applyMatrix4(_inv);
      _lp.x = THREE.MathUtils.clamp(_lp.x, -W / 2 + 0.3, W / 2 - 0.3);
      _lp.z = THREE.MathUtils.clamp(_lp.z, -D / 2 + 0.25, D / 2 - 0.3);
      _lp.y = THREE.MathUtils.clamp(_lp.y, 0.25, H - 0.2);
      mirrorGroup.visible = _lp.z > mirrorLimitZ;   // 相机绕到镜子背后时隐藏镜子
      cam.copy(_lp).applyMatrix4(root.matrixWorld);
    },
    // 站台是否在店内；用于相机夹紧
    bounds: { W, D, H },
  };
}
