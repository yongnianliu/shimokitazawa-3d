import * as THREE from 'three';

/* =========================================================
 *  Saltline-inspired Procedural PBR Texture Generator
 *  Generates paired Albedo + Sobel NormalMap + RoughnessMap + EmissiveMap
 *  100% math/canvas, 0 KB external image files.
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

/* ---------- Heightfield -> Sobel NormalMap DataTexture ---------- */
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

/* ---------- Building Facade PBR Set (Albedo + Normal + Roughness + Emissive) ---------- */
export const FACADE_STYLES = {
  cream_tile: {
    wall: [232, 221, 202],
    trim: [198, 185, 166],
    frame: [48, 42, 50],
    tileW: 24, tileH: 12,
    grime: 0.22,
    cols: 5, balcony: true, seed: 101,
  },
  warm_plaster: {
    wall: [228, 206, 190],
    trim: [194, 168, 152],
    frame: [52, 40, 48],
    tileW: 64, tileH: 64,
    grime: 0.28,
    cols: 4, balcony: true, seed: 202,
  },
  shibuya_concrete: {
    wall: [198, 202, 212],
    trim: [154, 160, 174],
    frame: [38, 42, 56],
    tileW: 64, tileH: 32,
    grime: 0.25,
    cols: 5, balcony: false, seed: 303,
  },
  timber_retro: {
    wall: [192, 154, 120],
    trim: [134, 98, 72],
    frame: [48, 34, 28],
    tileW: 128, tileH: 10,
    grime: 0.26,
    cols: 4, balcony: true, seed: 404,
  },
  terracotta_brick: {
    wall: [194, 128, 108],
    trim: [152, 98, 84],
    frame: [46, 34, 40],
    tileW: 28, tileH: 12,
    grime: 0.26,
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

  // 1. Base procedural wall texture with micro-grain + mortar seams + weathering streaks
  const imgD = gD.createImageData(W, H);
  const imgR = gR.createImageData(W, H);
  const heights = new Float32Array(W * H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H;
      const nFine = smoothNoise(u * 64 + cfg.seed, v * 64);
      const nMed = fbm(u * 10 + cfg.seed * 0.1, v * 10, 3);
      const streak = fbm(u * 26 + cfg.seed * 0.3, v * 4.5, 3);

      // Brick / ceramic tile / concrete panel mortar seam
      const rowIdx = Math.floor(y / cfg.tileH);
      const xOff = (rowIdx % 2) * (cfg.tileW * 0.5);
      const inHSeam = (y % cfg.tileH) < 2;
      const inVSeam = ((x + xOff) % cfg.tileW) < 2;
      const seam = (inHSeam || inVSeam) ? 1.0 : 0.0;

      // Subtle weathering / patina variation
      const wear = (nMed - 0.5) * 24 - Math.max(0, streak - 0.55) * 48 * cfg.grime;
      const grain = (nFine - 0.5) * 14;
      const seamDark = seam * -24;

      const idx = (y * W + x) * 4;
      imgD.data[idx] = Math.max(0, Math.min(255, cfg.wall[0] + wear + grain + seamDark));
      imgD.data[idx + 1] = Math.max(0, Math.min(255, cfg.wall[1] + wear + grain + seamDark));
      imgD.data[idx + 2] = Math.max(0, Math.min(255, cfg.wall[2] + wear + grain + seamDark));
      imgD.data[idx + 3] = 255;

      // Wall roughness: ceramic tile slightly satin (0.62), plaster/concrete rougher (0.84)
      const baseRough = cfg.tileW <= 28 ? 0.64 : 0.82;
      const rv = Math.max(0, Math.min(255, (baseRough + seam * 0.14 + (nFine - 0.5) * 0.12) * 255));
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
      imgR.data[idx + 3] = 255;

      heights[y * W + x] = 0.68 - seam * 0.28 + nFine * 0.10 + nMed * 0.08;
    }
  }
  gD.putImageData(imgD, 0, 0);
  gR.putImageData(imgR, 0, 0);

  gE.fillStyle = '#000000';
  gE.fillRect(0, 0, W, H);

  // Helper to paint heights in a rectangle (recessed windows / raised sills)
  const setHeightRect = (rx, ry, rw, rh, val) => {
    const x0 = Math.max(0, Math.floor(rx)), x1 = Math.min(W, Math.ceil(rx + rw));
    const y0 = Math.max(0, Math.floor(ry)), y1 = Math.min(H, Math.ceil(ry + rh));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) heights[yy * W + xx] = val;
    }
  };

  // 2. Paint 4 floors of recessed architectural windows, sills, rain streaks, balconies
  const rows = 4;
  const cols = cfg.cols;
  const rowH = H / rows;
  const colW = W / cols;
  const trimRGB = `rgb(${cfg.trim[0]},${cfg.trim[1]},${cfg.trim[2]})`;
  const frameRGB = `rgb(${cfg.frame[0]},${cfg.frame[1]},${cfg.frame[2]})`;

  for (let r = 0; r < rows; r++) {
    const y0 = r * rowH;

    // Protruding concrete floor cornice slab
    gD.fillStyle = trimRGB;
    gD.fillRect(0, y0, W, 12);
    gD.fillStyle = 'rgba(30, 20, 38, 0.24)';
    gD.fillRect(0, y0 + 12, W, 9);
    gR.fillStyle = 'rgb(215,215,215)';
    gR.fillRect(0, y0, W, 12);
    setHeightRect(0, y0, W, 12, 0.94);

    for (let c = 0; c < cols; c++) {
      const padX = colW * 0.20;
      const wx = c * colW + padX;
      const ww = colW - padX * 2;
      const wy = y0 + 27;
      const wh = rowH - 50;

      // Subtle rain-stain drips under both ends of the window sill (huge realism boost!)
      const stainGrad = gD.createLinearGradient(0, wy + wh + 6, 0, wy + wh + 28);
      stainGrad.addColorStop(0, 'rgba(42, 30, 38, 0.28)');
      stainGrad.addColorStop(1, 'rgba(42, 30, 38, 0.0)');
      gD.fillStyle = stainGrad;
      gD.fillRect(wx - 4, wy + wh + 6, 8, 22);
      gD.fillRect(wx + ww - 4, wy + wh + 6, 8, 22);

      // Recessed window frame
      gD.fillStyle = frameRGB;
      gD.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      gR.fillStyle = 'rgb(95,95,95)';
      gR.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      setHeightRect(wx - 4, wy - 4, ww + 8, wh + 8, 0.32);

      // Deeply recessed glass pane -> ULTRA-LOW ROUGHNESS (0.07) so PMREM sunset sky reflects!
      const lit = rnd() < 0.34;
      setHeightRect(wx, wy, ww, wh, 0.14);
      gR.fillStyle = 'rgb(18,18,18)'; // glossy reflective glass!
      gR.fillRect(wx, wy, ww, wh);

      if (lit) {
        // Warm tungsten apartment/shop interior with subtle ceiling/curtain gradient
        const warmCols = ['#ffd07a', '#ffba63', '#ffe5a8', '#ffa860'];
        const col = warmCols[(rnd() * warmCols.length) | 0];
        const ig = gD.createLinearGradient(wx, wy, wx, wy + wh);
        ig.addColorStop(0, '#fff4cf');
        ig.addColorStop(0.55, col);
        ig.addColorStop(1, '#d97b43');
        gD.fillStyle = ig;
        gD.fillRect(wx, wy, ww, wh);

        // Subtle interior curtain/furniture silhouette
        if (rnd() < 0.55) {
          gD.fillStyle = 'rgba(72, 38, 34, 0.22)';
          gD.fillRect(wx, wy, ww * 0.24, wh);
        }

        // Emissive map (feeds directly into HDR Bloom!)
        const eg = gE.createLinearGradient(wx, wy, wx, wy + wh);
        eg.addColorStop(0, '#ffe8b0');
        eg.addColorStop(1, col);
        gE.fillStyle = eg;
        gE.fillRect(wx, wy, ww, wh);
      } else {
        // Dark reflective twilight glass (lets PMREM sky reflection dominate!)
        const gg = gD.createLinearGradient(wx, wy, wx, wy + wh);
        gg.addColorStop(0, '#2a3359');
        gg.addColorStop(0.6, '#483f63');
        gg.addColorStop(1, '#7a525e');
        gD.fillStyle = gg;
        gD.fillRect(wx, wy, ww, wh);

        // Subtle venetian blinds / interior depth lines
        gD.fillStyle = 'rgba(20, 16, 30, 0.35)';
        gD.fillRect(wx, wy, ww, wh * 0.28);
      }

      // Crisp aluminum mullions
      gD.fillStyle = frameRGB;
      gD.fillRect(wx + ww * 0.48, wy, 3, wh);
      gD.fillRect(wx, wy + wh * 0.58, ww, 3);
      gE.fillStyle = '#000000';
      gE.fillRect(wx + ww * 0.48, wy, 3, wh);
      gE.fillRect(wx, wy + wh * 0.58, ww, 3);
      setHeightRect(wx + ww * 0.48, wy, 3, wh, 0.38);

      // Japanese balcony railing
      if (cfg.balcony) {
        const ry = wy + wh - 15;
        gD.fillStyle = frameRGB;
        gD.fillRect(wx - 7, ry, ww + 14, 4);
        for (let bx = wx - 5; bx <= wx + ww + 5; bx += 10) {
          gD.fillRect(bx, ry, 2, 18);
        }
        gE.fillStyle = '#000000';
        gE.fillRect(wx - 7, ry, ww + 14, 4);
        setHeightRect(wx - 7, ry, ww + 14, 4, 0.88);
      }

      // Protruding concrete window sill
      gD.fillStyle = trimRGB;
      gD.fillRect(wx - 6, wy + wh + 2, ww + 12, 6);
      setHeightRect(wx - 6, wy + wh + 2, ww + 12, 6, 0.92);
    }
  }

  return {
    map: wrapCanvasTex(cDiff, true),
    roughnessMap: wrapCanvasTex(cRough, false),
    emissiveMap: wrapCanvasTex(cEmis, true),
    normalMap: heightToNormalTexture(heights, W, H, 3.8),
  };
}

/* ---------- 1F Japanese Shopfront PBR Set ---------- */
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
  const heights = new Float32Array(W * H).fill(0.75);

  // Dark wood / stone storefront surround
  gD.fillStyle = '#3d2f2e';
  gD.fillRect(0, 0, W, H);
  gR.fillStyle = 'rgb(180,180,180)';
  gR.fillRect(0, 0, W, H);
  gE.fillStyle = '#000000';
  gE.fillRect(0, 0, W, H);

  // Lower stone plinth
  gD.fillStyle = '#52484c';
  gD.fillRect(0, H - 34, W, 34);

  // Warm illuminated display windows + sliding timber door
  const panes = [[22, 30, 260, 186], [306, 30, 182, 214]];
  for (const [x, y, w, h] of panes) {
    const grad = gD.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, '#fff4cf');
    grad.addColorStop(0.55, '#ffbe6b');
    grad.addColorStop(1, '#c97442');
    gD.fillStyle = grad;
    gD.fillRect(x, y, w, h);

    // Warm interior pendant lights + silhouette shelves
    gD.fillStyle = '#fffce0';
    gD.beginPath();
    gD.arc(x + w * 0.35, y + 34, 14, 0, Math.PI * 2);
    gD.arc(x + w * 0.72, y + 34, 12, 0, Math.PI * 2);
    gD.fill();

    gD.fillStyle = 'rgba(72, 38, 32, 0.32)';
    gD.fillRect(x, y + h * 0.68, w, 14);
    gD.fillRect(x + w * 0.48, y, 5, h);

    // Glossy shop glass roughness
    gR.fillStyle = 'rgb(16,16,16)';
    gR.fillRect(x, y, w, h);

    // Emissive glow
    const eg = gE.createLinearGradient(x, y, x, y + h);
    eg.addColorStop(0, '#ffeec2');
    eg.addColorStop(0.7, '#ffaa52');
    eg.addColorStop(1, '#b85f2c');
    gE.fillStyle = eg;
    gE.fillRect(x, y, w, h);
    gE.fillStyle = '#000000';
    gE.fillRect(x + w * 0.48, y, 5, h);

    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) heights[yy * W + xx] = 0.2;
    }
  }

  return {
    map: wrapCanvasTex(cDiff, true),
    roughnessMap: wrapCanvasTex(cRough, false),
    emissiveMap: wrapCanvasTex(cEmis, true),
    normalMap: heightToNormalTexture(heights, W, H, 3.2),
  };
}

/* ---------- Asphalt Micro-Grain Normal + Albedo + Puddle Noise ---------- */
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
      const g2 = fbm(u * 12, v * 12, 4);
      const base = 76 + g2 * 28 + (g1 - 0.5) * 26;
      const i = (y * W + x) * 4;
      imgD.data[i] = Math.min(255, base * 0.98);
      imgD.data[i + 1] = Math.min(255, base * 0.96);
      imgD.data[i + 2] = Math.min(255, base * 1.06);
      imgD.data[i + 3] = 255;
      heights[y * W + x] = g2 * 0.55 + g1 * 0.45;
    }
  }
  gD.putImageData(imgD, 0, 0);
  const map = wrapCanvasTex(cDiff, true);
  map.repeat.set(3, 3);
  const normalMap = heightToNormalTexture(heights, W, H, 2.6);
  normalMap.repeat.set(3, 3);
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
      const base = 152 + (n - 0.5) * 24 - seam * 28;
      const i = (y * W + x) * 4;
      imgD.data[i] = base * 1.03;
      imgD.data[i + 1] = base * 0.98;
      imgD.data[i + 2] = base * 0.98;
      imgD.data[i + 3] = 255;
      heights[y * W + x] = 0.7 - seam * 0.35 + n * 0.12;
    }
  }
  gD.putImageData(imgD, 0, 0);
  const map = wrapCanvasTex(cDiff, true);
  map.repeat.set(60, 60);
  const normalMap = heightToNormalTexture(heights, W, H, 2.4);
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
      const lap = ((y % 16) / 16);
      heights[y * W + x] = rib * 0.65 + lap * 0.35;
    }
  }
  const tex = heightToNormalTexture(heights, W, H, 3.5);
  tex.repeat.set(3, 3);
  return tex;
}
