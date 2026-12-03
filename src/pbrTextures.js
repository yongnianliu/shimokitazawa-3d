import * as THREE from 'three';

/* =========================================================
 *  Procedural PBR Texture Generator (v3 — Cinema Japanese Detail)
 *  Paired Albedo + Sobel NormalMap + RoughnessMap + EmissiveMap
 *  0 KB external images — 100% math + Canvas2D
 * ========================================================= */

function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x, y, oct = 4) {
  let v = 0, amp = 0.5;
  for (let i = 0; i < oct; i++) {
    v += amp * smoothNoise(x, y);
    x *= 2.02; y *= 2.01; amp *= 0.5;
  }
  return v;
}

function seededRng(seed) {
  let s = seed | 0;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
}

function heightToNormalTexture(heights, W, H, strength = 4.0) {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const ym = (y - 1 + H) % H;
    const yp = (y + 1) % H;
    for (let x = 0; x < W; x++) {
      const xm = (x - 1 + W) % W;
      const xp = (x + 1) % W;
      const dx = (heights[y * W + xp] - heights[y * W + xm]) * strength;
      const dy = (heights[yp * W + x] - heights[ym * W + x]) * strength;
      const dz = 1.0;
      const inv = 1.0 / Math.hypot(dx, dy, dz);
      const i = (y * W + x) * 4;
      data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((dz * inv * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function wrapCanvasTex(canvas, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* ---------- Building Facade PBR Set ---------- */
export const FACADE_STYLES = {
  cream_tile: {
    wall: [226, 215, 196],
    trim: [192, 180, 162],
    frame: [44, 38, 46],
    tileW: 24, tileH: 12,
    grime: 0.28,
    cols: 5, balcony: true, seed: 101,
  },
  warm_plaster: {
    wall: [222, 198, 182],
    trim: [186, 160, 145],
    frame: [48, 38, 46],
    tileW: 64, tileH: 64,
    grime: 0.34,
    cols: 4, balcony: true, seed: 202,
  },
  shibuya_concrete: {
    wall: [188, 192, 204],
    trim: [146, 152, 166],
    frame: [34, 38, 52],
    tileW: 64, tileH: 32,
    grime: 0.32,
    cols: 5, balcony: false, seed: 303,
  },
  timber_retro: {
    wall: [184, 146, 114],
    trim: [126, 92, 68],
    frame: [44, 31, 26],
    tileW: 128, tileH: 10,
    grime: 0.30,
    cols: 4, balcony: true, seed: 404,
  },
  terracotta_brick: {
    wall: [186, 120, 102],
    trim: [144, 92, 78],
    frame: [42, 30, 36],
    tileW: 28, tileH: 12,
    grime: 0.32,
    cols: 4, balcony: false, seed: 505,
  },
};

export function generateFacadePBR(cfg) {
  const W = 512, H = 512;
  const cDiff = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  const cEmis = document.createElement('canvas');
  cDiff.width = cRough.width = cEmis.width = W;
  cDiff.height = cRough.height = cEmis.height = H;
  const gD = cDiff.getContext('2d');
  const gR = cRough.getContext('2d');
  const gE = cEmis.getContext('2d');
  const rnd = seededRng(cfg.seed);

  const imgD = gD.createImageData(W, H);
  const imgR = gR.createImageData(W, H);
  const heights = new Float32Array(W * H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H;
      const nFine = smoothNoise(u * 72 + cfg.seed, v * 72);
      const nMed = fbm(u * 10 + cfg.seed * 0.1, v * 10, 3);
      const streak = fbm(u * 28 + cfg.seed * 0.3, v * 4.2, 3);

      const rowIdx = Math.floor(y / cfg.tileH);
      const xOff = (rowIdx % 2) * (cfg.tileW * 0.5);
      const inHSeam = (y % cfg.tileH) < 2;
      const inVSeam = ((x + xOff) % cfg.tileW) < 2;
      const seam = (inHSeam || inVSeam) ? 1.0 : 0.0;

      // Subtle per-tile tonal variation makes brick & ceramic walls look genuinely photographed!
      const tileTone = (hash2(Math.floor((x + xOff) / cfg.tileW), rowIdx) - 0.5) * (cfg.tileW <= 32 ? 16 : 6);
      const wear = (nMed - 0.5) * 28 - Math.max(0, streak - 0.52) * 56 * cfg.grime;
      const grain = (nFine - 0.5) * 14;
      const seamDark = seam * -28;

      const idx = (y * W + x) * 4;
      imgD.data[idx] = Math.max(0, Math.min(255, cfg.wall[0] + wear + grain + seamDark + tileTone));
      imgD.data[idx + 1] = Math.max(0, Math.min(255, cfg.wall[1] + wear + grain + seamDark + tileTone));
      imgD.data[idx + 2] = Math.max(0, Math.min(255, cfg.wall[2] + wear + grain + seamDark + tileTone));
      imgD.data[idx + 3] = 255;

      const baseRough = cfg.tileW <= 28 ? 0.62 : 0.84;
      const rv = Math.max(0, Math.min(255, (baseRough + seam * 0.15 + (nFine - 0.5) * 0.14) * 255));
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
      imgR.data[idx + 3] = 255;

      heights[y * W + x] = 0.68 - seam * 0.32 + nFine * 0.10 + nMed * 0.08;
    }
  }
  gD.putImageData(imgD, 0, 0);
  gR.putImageData(imgR, 0, 0);

  gE.fillStyle = '#000000';
  gE.fillRect(0, 0, W, H);

  const setHeightRect = (rx, ry, rw, rh, val) => {
    const x0 = Math.max(0, Math.floor(rx)), x1 = Math.min(W, Math.ceil(rx + rw));
    const y0 = Math.max(0, Math.floor(ry)), y1 = Math.min(H, Math.ceil(ry + rh));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) heights[yy * W + xx] = val;
    }
  };

  const rows = 4;
  const cols = cfg.cols;
  const rowH = H / rows;
  const colW = W / cols;
  const trimRGB = `rgb(${cfg.trim[0]},${cfg.trim[1]},${cfg.trim[2]})`;
  const frameRGB = `rgb(${cfg.frame[0]},${cfg.frame[1]},${cfg.frame[2]})`;

  for (let r = 0; r < rows; r++) {
    const y0 = r * rowH;

    // Protruding floor slab with soft shadow gradient below
    gD.fillStyle = trimRGB;
    gD.fillRect(0, y0, W, 11);
    const slabSh = gD.createLinearGradient(0, y0 + 11, 0, y0 + 25);
    slabSh.addColorStop(0, 'rgba(26, 16, 36, 0.34)');
    slabSh.addColorStop(1, 'rgba(26, 16, 36, 0.0)');
    gD.fillStyle = slabSh;
    gD.fillRect(0, y0 + 11, W, 14);
    gR.fillStyle = 'rgb(218,218,218)';
    gR.fillRect(0, y0, W, 11);
    setHeightRect(0, y0, W, 11, 0.94);

    for (let c = 0; c < cols; c++) {
      const padX = colW * 0.20;
      const wx = c * colW + padX;
      const ww = colW - padX * 2;
      const wy = y0 + 27;
      const wh = rowH - 50;

      // Subtle rain-stain drips under both ends of the window sill
      const stainGrad = gD.createLinearGradient(0, wy + wh + 6, 0, wy + wh + 30);
      stainGrad.addColorStop(0, 'rgba(38, 26, 36, 0.32)');
      stainGrad.addColorStop(1, 'rgba(38, 26, 36, 0.0)');
      gD.fillStyle = stainGrad;
      gD.fillRect(wx - 4, wy + wh + 6, 8, 24);
      gD.fillRect(wx + ww - 4, wy + wh + 6, 8, 24);

      // Recessed window frame
      gD.fillStyle = frameRGB;
      gD.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      gR.fillStyle = 'rgb(95,95,95)';
      gR.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      setHeightRect(wx - 4, wy - 4, ww + 8, wh + 8, 0.30);

      const lit = rnd() < 0.30;
      setHeightRect(wx, wy, ww, wh, 0.14);
      gR.fillStyle = 'rgb(16,16,16)';
      gR.fillRect(wx, wy, ww, wh);

      if (lit) {
        const warmCols = ['#ffca6e', '#ffb359', '#ffe09c', '#ffa358'];
        const col = warmCols[(rnd() * warmCols.length) | 0];
        const ig = gD.createLinearGradient(wx, wy, wx, wy + wh);
        ig.addColorStop(0, '#fff2c4');
        ig.addColorStop(0.5, col);
        ig.addColorStop(1, '#a85a32');
        gD.fillStyle = ig;
        gD.fillRect(wx, wy, ww, wh);

        // Interior curtains / room depth shading
        if (rnd() < 0.65) {
          gD.fillStyle = 'rgba(56, 28, 30, 0.32)';
          gD.fillRect(wx, wy, ww * 0.26, wh);
          gD.fillRect(wx + ww * 0.80, wy, ww * 0.20, wh);
        }
        // Subtle ceiling shadow at very top of glass
        gD.fillStyle = 'rgba(42, 22, 24, 0.25)';
        gD.fillRect(wx, wy, ww, wh * 0.16);

        const eg = gE.createLinearGradient(wx, wy, wx, wy + wh);
        eg.addColorStop(0, '#ffe29e');
        eg.addColorStop(0.6, col);
        eg.addColorStop(1, '#7a3c1c');
        gE.fillStyle = eg;
        gE.fillRect(wx, wy, ww, wh);
        if (rnd() < 0.65) {
          gE.fillStyle = 'rgba(0,0,0,0.55)';
          gE.fillRect(wx, wy, ww * 0.24, wh);
        }
      } else {
        const gg = gD.createLinearGradient(wx, wy, wx, wy + wh);
        gg.addColorStop(0, '#222b4d');
        gg.addColorStop(0.6, '#3e3859');
        gg.addColorStop(1, '#6e4957');
        gD.fillStyle = gg;
        gD.fillRect(wx, wy, ww, wh);

        // Interior blinds / room depth
        gD.fillStyle = 'rgba(16, 14, 28, 0.42)';
        gD.fillRect(wx, wy, ww, wh * 0.32);
      }

      // Mullions
      gD.fillStyle = frameRGB;
      gD.fillRect(wx + ww * 0.48, wy, 3, wh);
      gD.fillRect(wx, wy + wh * 0.58, ww, 3);
      gE.fillStyle = '#000000';
      gE.fillRect(wx + ww * 0.48, wy, 3, wh);
      gE.fillRect(wx, wy + wh * 0.58, ww, 3);
      setHeightRect(wx + ww * 0.48, wy, 3, wh, 0.38);

      if (cfg.balcony) {
        const ry = wy + wh - 15;
        gD.fillStyle = frameRGB;
        gD.fillRect(wx - 7, ry, ww + 14, 4);
        for (let bx = wx - 5; bx <= wx + ww + 5; bx += 10) gD.fillRect(bx, ry, 2, 18);
        gE.fillStyle = '#000000';
        gE.fillRect(wx - 7, ry, ww + 14, 4);
        setHeightRect(wx - 7, ry, ww + 14, 4, 0.88);
      }

      gD.fillStyle = trimRGB;
      gD.fillRect(wx - 6, wy + wh + 2, ww + 12, 6);
      setHeightRect(wx - 6, wy + wh + 2, ww + 12, 6, 0.92);
    }
  }

  return {
    map: wrapCanvasTex(cDiff, true),
    roughnessMap: wrapCanvasTex(cRough, false),
    emissiveMap: wrapCanvasTex(cEmis, true),
    normalMap: heightToNormalTexture(heights, W, H, 4.0),
  };
}

/* ---------- Realistic Detailed 1F Japanese Storefront PBR (No Flat Orange Wall!) ---------- */
export function generateShopfrontPBR() {
  const W = 512, H = 256;
  const cDiff = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  const cEmis = document.createElement('canvas');
  cDiff.width = cRough.width = cEmis.width = W;
  cDiff.height = cRough.height = cEmis.height = H;
  const gD = cDiff.getContext('2d');
  const gR = cRough.getContext('2d');
  const gE = cEmis.getContext('2d');
  const heights = new Float32Array(W * H).fill(0.78);

  // Dark weathered timber / stone facade frame
  gD.fillStyle = '#332729';
  gD.fillRect(0, 0, W, H);
  gR.fillStyle = 'rgb(190,190,190)';
  gR.fillRect(0, 0, W, H);
  gE.fillStyle = '#000000';
  gE.fillRect(0, 0, W, H);

  // Subtle vertical cedar wood planks on wainscot & pilasters
  for (let x = 0; x < W; x += 12) {
    gD.fillStyle = x % 24 === 0 ? 'rgba(255,220,190,0.05)' : 'rgba(0,0,0,0.12)';
    gD.fillRect(x, 0, 10, H);
  }

  // Lower stone/tile kickplate plinth (grounds the storefront!)
  gD.fillStyle = '#473e44';
  gD.fillRect(0, H - 58, W, 58);
  gD.fillStyle = '#261f24';
  gD.fillRect(0, H - 62, W, 4);
  for (let x = 0; x < W; x += 32) {
    gD.fillStyle = 'rgba(0,0,0,0.18)';
    gD.fillRect(x, H - 58, 2, 58);
  }

  // Upper dark lintel fascia
  gD.fillStyle = '#282026';
  gD.fillRect(0, 0, W, 30);

  // Two distinct storefront openings: Left display window (with wainscot below) + Right glass sliding door
  const openings = [
    { x: 24, y: 36, w: 268, h: 152, door: false },
    { x: 318, y: 36, w: 168, h: 210, door: true },
  ];

  for (const op of openings) {
    const { x, y, w, h, door } = op;

    // Deep warm interior backdrop (darker at ceiling & floor, warmest near center pendant lamps!)
    const bg = gD.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, '#4f2c24');
    bg.addColorStop(0.28, '#c97a42');
    bg.addColorStop(0.55, '#f2b15c');
    bg.addColorStop(0.85, '#8c4829');
    bg.addColorStop(1, '#3b201c');
    gD.fillStyle = bg;
    gD.fillRect(x, y, w, h);

    // Warm glowing interior pendant lamp pools (real focal highlights!)
    const lamps = door ? [0.5] : [0.28, 0.72];
    for (const lxFrac of lamps) {
      const lx = x + w * lxFrac;
      const ly = y + 38;
      // Lamp cord
      gD.fillStyle = '#24181a';
      gD.fillRect(lx - 1, y, 2, 30);
      // Warm radial light halo on interior back wall
      const rg = gD.createRadialGradient(lx, ly + 8, 4, lx, ly + 18, 72);
      rg.addColorStop(0, 'rgba(255, 246, 205, 0.95)');
      rg.addColorStop(0.35, 'rgba(255, 190, 96, 0.55)');
      rg.addColorStop(1, 'rgba(255, 140, 60, 0.0)');
      gD.fillStyle = rg;
      gD.fillRect(x, y, w, h);

      // Emissive halo (soft localized glow, NOT solid flat orange!)
      const eg = gE.createRadialGradient(lx, ly + 8, 4, lx, ly + 22, 86);
      eg.addColorStop(0, 'rgba(255, 238, 178, 0.92)');
      eg.addColorStop(0.42, 'rgba(235, 152, 72, 0.48)');
      eg.addColorStop(1, 'rgba(110, 56, 28, 0.10)');
      gE.fillStyle = eg;
      gE.fillRect(x, y, w, h);

      // Lamp shade silhouette
      gD.fillStyle = '#332426';
      gD.beginPath();
      gD.moveTo(lx - 12, ly);
      gD.lineTo(lx + 12, ly);
      gD.lineTo(lx + 6, ly - 10);
      gD.lineTo(lx - 6, ly - 10);
      gD.closePath();
      gD.fill();
    }

    // Interior storytelling silhouettes: shelves, clothing rack / coffee counter, café stools
    gD.fillStyle = 'rgba(46, 24, 24, 0.52)';
    if (!door) {
      // Display counter + mugs/books silhouettes
      gD.fillRect(x, y + h - 42, w, 42);
      gD.fillRect(x + 18, y + h - 78, 46, 36);
      gD.fillRect(x + 92, y + h - 66, 62, 24);
      gD.fillRect(x + 184, y + h - 84, 52, 42);
      // Hanging noren curtain cloth at top of window
      gD.fillStyle = 'rgba(54, 42, 66, 0.65)';
      gD.fillRect(x, y, w, 24);
      gE.fillStyle = 'rgba(0, 0, 0, 0.68)';
      gE.fillRect(x, y, w, 24);
      gE.fillRect(x, y + h - 40, w, 40);
    } else {
      // Sliding door horizontal transom bar + wooden handle
      gD.fillStyle = '#2d2022';
      gD.fillRect(x, y + h * 0.52, w, 7);
      gD.fillRect(x + w * 0.48, y, 6, h);
      gD.fillStyle = '#c9a675';
      gD.fillRect(x + w * 0.41, y + h * 0.46, 4, 24);
      gE.fillStyle = '#000000';
      gE.fillRect(x, y + h * 0.52, w, 7);
      gE.fillRect(x + w * 0.48, y, 6, h);
    }

    // Crisp vertical window mullions
    gD.fillStyle = '#2d2022';
    gD.fillRect(x + w * 0.33, y, 4, h);
    gD.fillRect(x + w * 0.67, y, 4, h);
    gE.fillStyle = '#000000';
    gE.fillRect(x + w * 0.33, y, 4, h);
    gE.fillRect(x + w * 0.67, y, 4, h);

    // Subtle twilight glass reflection diagonal streak
    gD.fillStyle = 'rgba(185, 195, 240, 0.14)';
    gD.beginPath();
    gD.moveTo(x + w * 0.1, y);
    gD.lineTo(x + w * 0.28, y);
    gD.lineTo(x + w * 0.05, y + h);
    gD.lineTo(x, y + h);
    gD.closePath();
    gD.fill();

    // Glossy display glass roughness (0.08) + recessed height
    gR.fillStyle = 'rgb(20,20,20)';
    gR.fillRect(x, y, w, h);
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) heights[yy * W + xx] = 0.18;
    }
  }

  return {
    map: wrapCanvasTex(cDiff, true),
    roughnessMap: wrapCanvasTex(cRough, false),
    emissiveMap: wrapCanvasTex(cEmis, true),
    normalMap: heightToNormalTexture(heights, W, H, 3.4),
  };
}

/* ---------- Striped Weathered Japanese Canvas Awning PBR ---------- */
export function generateAwningMaterials() {
  const palettes = [
    ['#b83d33', '#efe2c8'], // classic red & cream
    ['#2b5d6e', '#eee4cf'], // teal & cream
    ['#c47829', '#f2e5cb'], // ochre & cream
    ['#3c6648', '#ece0c6'], // matcha green & cream
    ['#8a3344', '#ebd9c3'], // burgundy & cream
    ['#32426b', '#ebe2cf'], // indigo & cream
  ];

  // Shared cloth rib normal map
  const W = 128, H = 128;
  const heights = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const rib = Math.sin((x / W) * Math.PI * 16) * 0.5 + 0.5;
      const weave = hash2(x, y) * 0.25;
      heights[y * W + x] = rib * 0.75 + weave;
    }
  }
  const normalMap = heightToNormalTexture(heights, W, H, 2.2);

  return palettes.map(([cA, cB]) => {
    const c = document.createElement('canvas');
    c.width = c.height = W;
    const g = c.getContext('2d');
    const stripes = 8;
    const sw = W / stripes;
    for (let i = 0; i < stripes; i++) {
      g.fillStyle = i % 2 === 0 ? cA : cB;
      g.fillRect(i * sw, 0, sw, H);
    }
    // Weathering grime gradient toward front edge & subtle sun fade
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(35, 22, 26, 0.22)');
    grad.addColorStop(0.5, 'rgba(255, 235, 210, 0.04)');
    grad.addColorStop(1, 'rgba(28, 18, 22, 0.30)');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    return new THREE.MeshStandardMaterial({
      map: wrapCanvasTex(c, true),
      normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.82,
      metalness: 0.02,
    });
  });
}

/* ---------- Asphalt Micro-Grain + Tar Cracks PBR ---------- */
export function generateAsphaltPBR() {
  const W = 256, H = 256;
  const cDiff = document.createElement('canvas');
  cDiff.width = cDiff.height = W;
  const gD = cDiff.getContext('2d');
  const imgD = gD.createImageData(W, H);
  const heights = new Float32Array(W * H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H;
      const g1 = hash2(x * 1.3, y * 1.3);
      const g2 = fbm(u * 10, v * 10, 4);
      const crackN = Math.abs(fbm(u * 6 + 4.1, v * 6 + 2.3, 3) - 0.5);
      const crack = crackN < 0.016 ? -22 : 0;
      const base = 84 + g2 * 30 + (g1 - 0.5) * 30 + crack;
      const i = (y * W + x) * 4;
      imgD.data[i] = Math.max(0, Math.min(255, base * 0.98));
      imgD.data[i + 1] = Math.max(0, Math.min(255, base * 0.96));
      imgD.data[i + 2] = Math.max(0, Math.min(255, base * 1.05));
      imgD.data[i + 3] = 255;
      heights[y * W + x] = g2 * 0.52 + g1 * 0.48 + (crack < 0 ? -0.35 : 0);
    }
  }
  gD.putImageData(imgD, 0, 0);
  const map = wrapCanvasTex(cDiff, true);
  map.repeat.set(2.5, 2.5);
  const normalMap = heightToNormalTexture(heights, W, H, 3.0);
  normalMap.repeat.set(2.5, 2.5);
  return { map, normalMap };
}

/* ---------- Sidewalk Paving Grid PBR ---------- */
export function generateSidewalkPBR() {
  const W = 256, H = 256;
  const cDiff = document.createElement('canvas');
  cDiff.width = cDiff.height = W;
  const gD = cDiff.getContext('2d');
  const imgD = gD.createImageData(W, H);
  const heights = new Float32Array(W * H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H;
      const n = fbm(u * 10 + 5, v * 10 + 3, 3);
      const seam = (x % 32 < 2 || y % 32 < 2) ? 1 : 0;
      const tileVar = (hash2(Math.floor(x / 32), Math.floor(y / 32)) - 0.5) * 14;
      const base = 148 + (n - 0.5) * 24 - seam * 30 + tileVar;
      const i = (y * W + x) * 4;
      imgD.data[i] = Math.max(0, Math.min(255, base * 1.02));
      imgD.data[i + 1] = Math.max(0, Math.min(255, base * 0.98));
      imgD.data[i + 2] = Math.max(0, Math.min(255, base * 0.98));
      imgD.data[i + 3] = 255;
      heights[y * W + x] = 0.72 - seam * 0.38 + n * 0.12;
    }
  }
  gD.putImageData(imgD, 0, 0);
  const map = wrapCanvasTex(cDiff, true);
  map.repeat.set(60, 60);
  const normalMap = heightToNormalTexture(heights, W, H, 2.6);
  normalMap.repeat.set(60, 60);
  return { map, normalMap };
}

/* ---------- Japanese Kawara Corrugated Roof Tile Normal Map ---------- */
export function generateKawaraNormal() {
  const W = 128, H = 128;
  const heights = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const rib = Math.sin((x / W) * Math.PI * 16) * 0.5 + 0.5;
      const lap = (y % 16) / 16;
      heights[y * W + x] = rib * 0.65 + lap * 0.35;
    }
  }
  const tex = heightToNormalTexture(heights, W, H, 3.6);
  tex.repeat.set(3, 3);
  return tex;
}

/* ---------- Soft Radial Contact Shadow Disc Texture ---------- */
export function createContactShadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 31);
  grad.addColorStop(0, 'rgba(20, 12, 28, 0.62)');
  grad.addColorStop(0.55, 'rgba(20, 12, 28, 0.28)');
  grad.addColorStop(1, 'rgba(20, 12, 28, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/* ---------- Painterly Makoto Shinkai Anime Leaf Cluster Textures (Broadleaf + Airy Fineleaf) ---------- */
export function generateAnimeLeafTextures() {
  function makeCluster(seed, fine) {
    const W = 256, H = 256;
    const c = document.createElement('canvas');
    c.width = c.height = W;
    const g = c.getContext('2d');
    const rnd = seededRng(seed);
    g.clearRect(0, 0, W, H);

    // Neutral high-value desaturated olive-white base so InstancedMesh.setColorAt()
    // can tint trees cleanly from deep emerald evergreen to golden ginkgo & autumn maple!
    const shades = ['#7d8c78', '#96a68d', '#b0bf9f', '#cad6b4', '#e0e8c8', '#f2f5db'];
    const count = fine ? 96 : 64;

    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      // Airy organic silhouette with natural holes so sunset light filters through
      const r = Math.pow(rnd(), fine ? 0.58 : 0.68) * (fine ? 92 : 84);
      const x = W * 0.5 + Math.cos(a) * r;
      const y = H * 0.5 + Math.sin(a) * r;
      const distNorm = Math.min(1, r / 92);
      const rx = fine ? (10 + rnd() * 14) : (16 + rnd() * 20);
      const ry = fine ? (5 + rnd() * 7) : (9 + rnd() * 12);
      const rot = a + (rnd() - 0.5) * 1.4;

      const brightBias = distNorm * 0.52 + (1.0 - y / H) * 0.48;
      const idx = Math.min(shades.length - 1, Math.floor(brightBias * shades.length));
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.fillStyle = shades[idx];
      g.beginPath();
      if (fine) {
        // Pointed Japanese maple / zelkova leaf silhouette
        g.moveTo(-rx, 0);
        g.quadraticCurveTo(0, -ry * 1.35, rx, 0);
        g.quadraticCurveTo(0, ry * 1.35, -rx, 0);
      } else {
        g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      }
      g.fill();

      if (idx >= 3 && rnd() < 0.55) {
        g.fillStyle = 'rgba(255, 255, 240, 0.28)';
        g.beginPath();
        g.ellipse(rx * 0.18, -ry * 0.18, rx * 0.42, ry * 0.32, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  return {
    broadleaf: makeCluster(777, false),
    fineleaf: makeCluster(919, true),
  };
}

/* ---------- Japanese Split Noren Fabric Curtain Textures ---------- */
export function generateNorenMaterials() {
  const configs = [
    { bg: '#213354', text: '珈琲', accent: '#f7ead2' },
    { bg: '#8f2d2b', text: '酒処', accent: '#fff2d9' },
    { bg: '#305448', text: '喫茶', accent: '#f5e8ce' },
    { bg: '#473352', text: '古着', accent: '#f7e4c8' },
  ];

  return configs.map(({ bg, text, accent }) => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 128);

    // 3 split cloth panels with vertical slits
    const panels = 3;
    const pw = 256 / panels;
    for (let i = 0; i < panels; i++) {
      g.fillStyle = bg;
      g.fillRect(i * pw + 4, 0, pw - 8, 120);
      // Subtle linen fabric grain
      g.fillStyle = 'rgba(255,240,220,0.06)';
      for (let y = 0; y < 120; y += 6) g.fillRect(i * pw + 4, y, pw - 8, 2);
      // Top rod hem
      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.fillRect(i * pw + 4, 0, pw - 8, 10);
    }

    // Center crest / Kanji stamp
    g.strokeStyle = accent;
    g.lineWidth = 3;
    g.beginPath();
    g.arc(128, 64, 28, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = accent;
    g.font = '700 22px "Zen Kaku Gothic New", "Noto Sans JP", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 128, 65);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0.0,
    });
  });
}

