import * as THREE from 'three';

/* =========================================================
 *  二次元动漫风黄昏 — 材质、天穹着色器与程序化日式贴图
 * ========================================================= */

export const MOODS = {
  sunset: {
    label: '黄昏 17:15',
    sunDir: new THREE.Vector3(-0.78, 0.25, -0.58).normalize(),
    sunColor: 0xffbc70,
    sunIntensity: 2.3,
    hemiSky: 0xffb388,
    hemiGround: 0x5c426b,
    hemiIntensity: 1.25,
    fillColor: 0x7e92e6,
    fillIntensity: 0.55,
    fogColor: 0xeb9273,
    fogNear: 105,
    fogFar: 365,
    skyTop: 0x1e3373,
    skyMid: 0xcf6174,
    skyHorizon: 0xffb861,
    cloudDark: 0x553b6e,
    cloudLit: 0xffd794,
    skylineColor: 0x6f4e78,
    windowGlow: 0.34,
    lampGlow: 0.55,
    outlineColor: 0x2e1b2e,
    exposure: 1.06,
  },
  magic: {
    label: '逢魔 17:50',
    sunDir: new THREE.Vector3(-0.82, 0.13, -0.56).normalize(),
    sunColor: 0xff7e57,
    sunIntensity: 1.75,
    hemiSky: 0xd46e8a,
    hemiGround: 0x3b2a54,
    hemiIntensity: 1.05,
    fillColor: 0x6d7fd6,
    fillIntensity: 0.62,
    fogColor: 0xa15172,
    fogNear: 90,
    fogFar: 340,
    skyTop: 0x152052,
    skyMid: 0x943760,
    skyHorizon: 0xf5764e,
    cloudDark: 0x3a2452,
    cloudLit: 0xff9a6e,
    skylineColor: 0x452d57,
    windowGlow: 1.05,
    lampGlow: 1.1,
    outlineColor: 0x1f1326,
    exposure: 1.03,
  },
  bluehour: {
    label: '蓝调 18:30',
    sunDir: new THREE.Vector3(-0.84, 0.06, -0.54).normalize(),
    sunColor: 0x9cb2ff,
    sunIntensity: 0.9,
    hemiSky: 0x5876bf,
    hemiGround: 0x24213d,
    hemiIntensity: 1.0,
    fillColor: 0xffa663,
    fillIntensity: 0.42,
    fogColor: 0x3a4d80,
    fogNear: 80,
    fogFar: 320,
    skyTop: 0x0c1436,
    skyMid: 0x28417a,
    skyHorizon: 0x785985,
    cloudDark: 0x1e2a52,
    cloudLit: 0x9c759c,
    skylineColor: 0x232f57,
    windowGlow: 1.65,
    lampGlow: 1.55,
    outlineColor: 0x131226,
    exposure: 1.02,
  },
};

/* ---------- 4-band Anime Cel Shading Gradient ---------- */
export function createToonGradient() {
  // Luminous anime shadow bands (never muddy pitch-black)
  const data = new Uint8Array([
    122, 122, 122, 255,
    168, 168, 168, 255,
    218, 218, 218, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/* ---------- Makoto Shinkai Style Anime Sunset Sky Dome ---------- */
export function createAnimeSky(mood) {
  const uniforms = {
    uTop: { value: new THREE.Color(mood.skyTop) },
    uMid: { value: new THREE.Color(mood.skyMid) },
    uHorizon: { value: new THREE.Color(mood.skyHorizon) },
    uCloudDark: { value: new THREE.Color(mood.cloudDark) },
    uCloudLit: { value: new THREE.Color(mood.cloudLit) },
    uSunDir: { value: mood.sunDir.clone() },
    uTime: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uCloudDark;
      uniform vec3 uCloudLit;
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = m * p * 2.02;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);

        vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.30, h));
        sky = mix(sky, uTop, smoothstep(0.24, 0.82, h));

        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        sky += uCloudLit * pow(sunAmt, 5.0) * 0.40;
        sky += vec3(1.0, 0.94, 0.78) * pow(sunAmt, 42.0) * 0.72;
        float disc = smoothstep(0.9964, 0.9983, sunAmt);
        sky = mix(sky, vec3(1.0, 0.98, 0.88), disc);

        if (d.y > 0.025) {
          vec2 uv = d.xz / (d.y + 0.16) * 0.85;
          uv.x += uTime * 0.008;
          uv.y -= uTime * 0.003;

          float n1 = fbm(uv * 1.45);
          float n2 = fbm(uv * 2.9 + vec2(3.1, 1.7));
          float density = n1 * 0.72 + n2 * 0.28;

          float mask = smoothstep(0.49, 0.60, density) * smoothstep(0.025, 0.15, d.y) * (1.0 - smoothstep(0.65, 0.95, d.y));
          float rim = smoothstep(0.48, 0.72, density + sunAmt * 0.24);
          float celRim = floor(rim * 3.0 + 0.35) / 3.0;
          vec3 cloudCol = mix(uCloudDark, uCloudLit, clamp(celRim * 0.85 + pow(sunAmt, 3.0) * 0.55, 0.0, 1.0));
          cloudCol += vec3(1.0, 0.82, 0.52) * pow(sunAmt, 6.0) * (1.0 - smoothstep(0.54, 0.66, density)) * 0.65;

          sky = mix(sky, cloudCol, mask * 0.88);
        }

        float horizonGlow = exp(-abs(d.y) * 14.0);
        sky = mix(sky, uHorizon * 1.08, horizonGlow * 0.38);

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 24), mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/* ---------- Procedural Anime Japanese Building Facades ---------- */
function seededRng(seed) {
  let s = seed | 0;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return ((s >>> 0) / 4294967296);
  };
}

const STYLE_CONFIGS = {
  cream_tile: {
    wall: '#ede2cf',
    trim: '#d4c5ad',
    frame: '#3d333d',
    tileLine: 'rgba(130,108,88,0.14)',
    seed: 101,
    cols: 5,
    balcony: true,
  },
  warm_plaster: {
    wall: '#e8d3c3',
    trim: '#ccb09f',
    frame: '#3d2e37',
    tileLine: 'rgba(120,86,74,0.11)',
    seed: 202,
    cols: 4,
    balcony: true,
  },
  shibuya_concrete: {
    wall: '#d5d8e0',
    trim: '#a7aebe',
    frame: '#323647',
    tileLine: 'rgba(60,68,90,0.16)',
    seed: 303,
    cols: 5,
    balcony: false,
  },
  timber_retro: {
    wall: '#cca987',
    trim: '#967052',
    frame: '#3a2720',
    tileLine: 'rgba(72,44,28,0.18)',
    seed: 404,
    cols: 4,
    balcony: true,
  },
  terracotta_brick: {
    wall: '#cf8e78',
    trim: '#a66958',
    frame: '#36262c',
    tileLine: 'rgba(84,42,36,0.20)',
    seed: 505,
    cols: 4,
    balcony: false,
  },
};

function paintFacadePair(cfg) {
  const W = 512;
  const H = 512;
  const cDiff = document.createElement('canvas');
  const cEmis = document.createElement('canvas');
  cDiff.width = cEmis.width = W;
  cDiff.height = cEmis.height = H;
  const g = cDiff.getContext('2d');
  const e = cEmis.getContext('2d');
  const rnd = seededRng(cfg.seed);

  g.fillStyle = cfg.wall;
  g.fillRect(0, 0, W, H);
  e.fillStyle = '#000000';
  e.fillRect(0, 0, W, H);

  g.strokeStyle = cfg.tileLine;
  g.lineWidth = 2;
  for (let y = 0; y < H; y += 16) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
  }
  for (let x = 0; x < W; x += 32) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke();
  }

  const rows = 4;
  const cols = cfg.cols;
  const rowH = H / rows;
  const colW = W / cols;

  for (let r = 0; r < rows; r++) {
    const y0 = r * rowH;
    g.fillStyle = cfg.trim;
    g.fillRect(0, y0, W, 11);
    g.fillStyle = 'rgba(42, 24, 48, 0.13)';
    g.fillRect(0, y0 + 11, W, 7);

    for (let c = 0; c < cols; c++) {
      const padX = colW * 0.21;
      const wx = c * colW + padX;
      const ww = colW - padX * 2;
      const wy = y0 + 28;
      const wh = rowH - 50;

      const lit = rnd() < 0.30;

      g.fillStyle = cfg.frame;
      g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

      if (lit) {
        const warmChoices = ['#ffd078', '#ffbd66', '#ffe3a6', '#ffb46e'];
        const col = warmChoices[(rnd() * warmChoices.length) | 0];
        const grad = g.createLinearGradient(wx, wy, wx, wy + wh);
        grad.addColorStop(0, '#fff2cc');
        grad.addColorStop(1, col);
        g.fillStyle = grad;
        g.fillRect(wx, wy, ww, wh);

        e.fillStyle = col;
        e.fillRect(wx, wy, ww, wh);
      } else {
        const grad = g.createLinearGradient(wx, wy, wx, wy + wh);
        grad.addColorStop(0, '#4c5587');
        grad.addColorStop(0.62, '#7b6894');
        grad.addColorStop(1, '#d68c82');
        g.fillStyle = grad;
        g.fillRect(wx, wy, ww, wh);

        g.fillStyle = 'rgba(255, 228, 194, 0.30)';
        g.beginPath();
        g.moveTo(wx + ww * 0.12, wy);
        g.lineTo(wx + ww * 0.42, wy);
        g.lineTo(wx + ww * 0.14, wy + wh);
        g.lineTo(wx, wy + wh);
        g.closePath();
        g.fill();
      }

      g.fillStyle = cfg.frame;
      g.fillRect(wx + ww * 0.48, wy, 3, wh);
      g.fillRect(wx, wy + wh * 0.58, ww, 3);
      e.fillStyle = '#000000';
      e.fillRect(wx + ww * 0.48, wy, 3, wh);
      e.fillRect(wx, wy + wh * 0.58, ww, 3);

      // Subtle Japanese balcony handrail across lower part of residential windows
      if (cfg.balcony) {
        const ry = wy + wh - 16;
        g.fillStyle = cfg.frame;
        g.fillRect(wx - 8, ry, ww + 16, 4);
        for (let bx = wx - 6; bx <= wx + ww + 6; bx += 11) {
          g.fillRect(bx, ry, 2, 20);
        }
        e.fillStyle = '#000000';
        e.fillRect(wx - 8, ry, ww + 16, 4);
      }

      g.fillStyle = cfg.trim;
      g.fillRect(wx - 6, wy + wh + 2, ww + 12, 6);
    }
  }

  const diffTex = new THREE.CanvasTexture(cDiff);
  diffTex.colorSpace = THREE.SRGBColorSpace;
  diffTex.wrapS = diffTex.wrapT = THREE.RepeatWrapping;
  diffTex.anisotropy = 4;

  const emisTex = new THREE.CanvasTexture(cEmis);
  emisTex.colorSpace = THREE.SRGBColorSpace;
  emisTex.wrapS = emisTex.wrapT = THREE.RepeatWrapping;
  emisTex.anisotropy = 4;

  return { diffTex, emisTex };
}

export function createMaterialLibrary(gradientMap, mood) {
  const facades = {};
  const litMaterials = [];

  for (const [key, cfg] of Object.entries(STYLE_CONFIGS)) {
    const { diffTex, emisTex } = paintFacadePair(cfg);
    const mat = new THREE.MeshToonMaterial({
      map: diffTex,
      emissive: new THREE.Color(0xffb45c),
      emissiveMap: emisTex,
      emissiveIntensity: mood.windowGlow,
      gradientMap,
    });
    facades[key] = mat;
    litMaterials.push(mat);
  }

  // Ground-floor glowing shopfront material
  const shopCanvas = document.createElement('canvas');
  const shopEmis = document.createElement('canvas');
  shopCanvas.width = shopEmis.width = 256;
  shopCanvas.height = shopEmis.height = 128;
  const sg = shopCanvas.getContext('2d');
  const se = shopEmis.getContext('2d');
  sg.fillStyle = '#3b2b28';
  sg.fillRect(0, 0, 256, 128);
  se.fillStyle = '#000000';
  se.fillRect(0, 0, 256, 128);
  // Wide warm shop window + door
  const sGrad = sg.createLinearGradient(0, 18, 0, 118);
  sGrad.addColorStop(0, '#fff2c9');
  sGrad.addColorStop(1, '#ffa857');
  for (const [x, w] of [[14, 140], [168, 72]]) {
    sg.fillStyle = sGrad;
    sg.fillRect(x, 18, w, 98);
    se.fillStyle = '#ffc570';
    se.fillRect(x, 18, w, 98);
    // Interior shelf silhouettes
    sg.fillStyle = 'rgba(92, 52, 42, 0.25)';
    sg.fillRect(x, 76, w, 12);
    sg.fillRect(x + w * 0.5, 18, 4, 98);
  }
  const shopDiffTex = new THREE.CanvasTexture(shopCanvas);
  shopDiffTex.colorSpace = THREE.SRGBColorSpace;
  shopDiffTex.wrapS = THREE.RepeatWrapping;
  const shopEmisTex = new THREE.CanvasTexture(shopEmis);
  shopEmisTex.colorSpace = THREE.SRGBColorSpace;
  shopEmisTex.wrapS = THREE.RepeatWrapping;

  const shopfrontMat = new THREE.MeshToonMaterial({
    map: shopDiffTex,
    emissive: new THREE.Color(0xffb562),
    emissiveMap: shopEmisTex,
    emissiveIntensity: mood.windowGlow * 1.15,
    gradientMap,
  });
  litMaterials.push(shopfrontMat);

  // Roof materials (anime terracotta, deep blue-grey Japanese kawara tile, weathered flat concrete)
  const roofs = {
    flat: new THREE.MeshToonMaterial({ color: 0x9c9499, gradientMap }),
    kawaraBlue: new THREE.MeshToonMaterial({ color: 0x576682, gradientMap }),
    kawaraRed: new THREE.MeshToonMaterial({ color: 0xa85249, gradientMap }),
    kawaraDark: new THREE.MeshToonMaterial({ color: 0x564e63, gradientMap }),
  };

  // Skyline distant silhouette material
  const skylineMat = new THREE.MeshToonMaterial({
    color: new THREE.Color(mood.skylineColor),
    gradientMap,
  });

  // Outline material (crisp anime ink edges)
  const outlineMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(mood.outlineColor),
    transparent: true,
    opacity: 0.58,
  });

  // Road / sidewalk / concrete materials (luminous warm dusk tones, never pitch-black)
  const roadMat = new THREE.MeshToonMaterial({ color: 0x6a647a, gradientMap });
  const shoppingRoadMat = new THREE.MeshToonMaterial({ color: 0x8f7775, gradientMap });
  const promenadeMat = new THREE.MeshToonMaterial({ color: 0xad9a8c, gradientMap });
  const concreteMat = new THREE.MeshToonMaterial({ color: 0xb8aca8, gradientMap });
  const darkMetalMat = new THREE.MeshToonMaterial({ color: 0x363442, gradientMap });
  const poleMat = new THREE.MeshToonMaterial({ color: 0x5c5358, gradientMap });
  const cableMat = new THREE.LineBasicMaterial({ color: 0x221726, transparent: true, opacity: 0.85 });

  // Lamp emissive bulb
  const lampBulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4a8 });

  // Tree foliage (warm anime green with sunset tone)
  const foliageA = new THREE.MeshToonMaterial({ color: 0x5f8f54, gradientMap });
  const foliageB = new THREE.MeshToonMaterial({ color: 0x7da356, gradientMap });
  const trunkMat = new THREE.MeshToonMaterial({ color: 0x63483b, gradientMap });

  // Awning colors (classic Japanese shotengai palette)
  const awningMats = [0xc94a3e, 0x35697a, 0xd68c38, 0x4a7554, 0x9e3e4d, 0x3b4d78].map(
    (c) => new THREE.MeshToonMaterial({ color: c, gradientMap })
  );

  // Vending machine material
  const vendTex = createVendingTexture();
  const vendEmisMat = new THREE.MeshToonMaterial({
    map: vendTex,
    emissive: new THREE.Color(0xfff0d4),
    emissiveMap: vendTex,
    emissiveIntensity: mood.lampGlow * 0.75,
    gradientMap,
  });
  litMaterials.push(vendEmisMat);

  return {
    facades,
    shopfrontMat,
    roofs,
    skylineMat,
    outlineMat,
    roadMat,
    shoppingRoadMat,
    promenadeMat,
    concreteMat,
    darkMetalMat,
    poleMat,
    cableMat,
    lampBulbMat,
    foliageA,
    foliageB,
    trunkMat,
    awningMats,
    vendEmisMat,
    litMaterials,
  };
}

function createVendingTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 192;
  const g = c.getContext('2d');
  g.fillStyle = '#f2ede4';
  g.fillRect(0, 0, 128, 192);
  // Red or blue top header
  g.fillStyle = '#d9483b';
  g.fillRect(0, 0, 128, 28);
  // Glowing drink display panel
  g.fillStyle = '#fff6dc';
  g.fillRect(10, 34, 108, 92);
  const drinkCols = ['#e65545', '#4ba3d9', '#f2b84b', '#66b868', '#ffffff', '#e87fa0'];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 6; col++) {
      g.fillStyle = drinkCols[(row * 3 + col) % drinkCols.length];
      g.fillRect(16 + col * 16, 42 + row * 28, 11, 20);
    }
  }
  // Dispense slot
  g.fillStyle = '#2c2733';
  g.fillRect(14, 144, 100, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const SIGN_PALETTES = [
  { bg: '#fff5e1', border: '#c93e32', text: '#b82e24' },
  { bg: '#263859', border: '#f5c26b', text: '#fff2cf' },
  { bg: '#c94336', border: '#fff2d6', text: '#fff7e6' },
  { bg: '#f2c14e', border: '#2e242b', text: '#2e242b' },
  { bg: '#2f6b64', border: '#f7e6c4', text: '#fff5db' },
  { bg: '#f7e9d7', border: '#38466e', text: '#243054' },
];

const signCache = new Map();

export function getSignMaterial(text, vertical, paletteIdx, mood) {
  const key = `${text}_${vertical ? 'v' : 'h'}_${paletteIdx % SIGN_PALETTES.length}`;
  if (signCache.has(key)) return signCache.get(key);

  const pal = SIGN_PALETTES[paletteIdx % SIGN_PALETTES.length];
  const c = document.createElement('canvas');
  c.width = vertical ? 96 : 256;
  c.height = vertical ? 288 : 96;
  const g = c.getContext('2d');

  g.fillStyle = pal.bg;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = pal.border;
  g.lineWidth = 8;
  g.strokeRect(6, 6, c.width - 12, c.height - 12);

  g.fillStyle = pal.text;
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  const chars = [...(text || '喫茶')].slice(0, 5);
  if (vertical) {
    const step = (c.height - 32) / Math.max(chars.length, 1);
    const fs = Math.min(44, step * 0.82);
    g.font = `700 ${fs}px "Zen Kaku Gothic New", "Noto Sans JP", "Noto Sans SC", sans-serif`;
    chars.forEach((ch, idx) => {
      g.fillText(ch, c.width / 2, 16 + step * (idx + 0.5));
    });
  } else {
    g.font = `700 40px "Zen Kaku Gothic New", "Noto Sans JP", "Noto Sans SC", sans-serif`;
    g.fillText(chars.join(''), c.width / 2, c.height / 2 + 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0xffd7a3),
    emissiveMap: tex,
    emissiveIntensity: mood.lampGlow * 0.55,
    roughness: 0.7,
  });
  signCache.set(key, mat);
  return mat;
}

export function updateSignGlow(intensity) {
  for (const mat of signCache.values()) {
    mat.emissiveIntensity = intensity * 0.55;
  }
}

/* ---------- Soft Halo Sprite for Street Lamps ---------- */
export function createGlowSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255, 244, 200, 1.0)');
  grad.addColorStop(0.28, 'rgba(255, 198, 115, 0.55)');
  grad.addColorStop(0.65, 'rgba(255, 138, 75, 0.14)');
  grad.addColorStop(1, 'rgba(255, 120, 60, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
