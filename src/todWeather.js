import * as THREE from 'three';

/* =========================================================
 *  Continuous 24h Time-of-Day (TOD) & Real-Time Weather System
 *  Works seamlessly in BOTH Realistic GI GLB mode & Pure Web mode
 * ========================================================= */

const TOD_KEYS = [
  {
    h: 0.0,
    label: '深夜',
    sunEl: -28, sunAz: 255,
    sunCol: 0x6f8ec8, sunInt: 0.14,
    hemiSky: 0x1a2645, hemiGround: 0x0b0e18, hemiInt: 0.18,
    fillCol: 0x2a3b64, fillInt: 0.16,
    fogCol: 0x0b1020, fogDens: 0.0022,
    skyTop: 0x070b18, skyMid: 0x101830, skyHoriz: 0x1c2540,
    cloudDark: 0x0c1124, cloudLit: 0x263458,
    skylineCol: 0x0c111e,
    hdrExp: 0.13, hdrTint: [0.24, 0.36, 0.78], hdrHoriz: [0.36, 0.42, 0.72],
    giScale: 1.45, emisScale: 1.25, pointScale: 1.85,
    exposure: 1.05, bloom: 0.48, godRay: 0.0, rimCol: 0x5c82cc, rimStr: 0.22,
    winGlow: 1.65, lampGlow: 2.35,
  },
  {
    h: 5.5,
    label: '破晓',
    sunEl: 2, sunAz: 82,
    sunCol: 0xffb38a, sunInt: 1.15,
    hemiSky: 0x6f88b8, hemiGround: 0x26293d, hemiInt: 0.52,
    fillCol: 0x8da4d8, fillInt: 0.42,
    fogCol: 0x4b5878, fogDens: 0.0024,
    skyTop: 0x1c2c52, skyMid: 0x52648f, skyHoriz: 0xd99b82,
    cloudDark: 0x3b486c, cloudLit: 0xffc7a6,
    skylineCol: 0x262f47,
    hdrExp: 0.56, hdrTint: [0.64, 0.78, 1.14], hdrHoriz: [1.22, 0.88, 0.76],
    giScale: 2.15, emisScale: 0.72, pointScale: 0.85,
    exposure: 1.06, bloom: 0.34, godRay: 0.22, rimCol: 0xffc09c, rimStr: 0.42,
    winGlow: 0.65, lampGlow: 1.1,
  },
  {
    h: 8.5,
    label: '清晨',
    sunEl: 32, sunAz: 108,
    sunCol: 0xfff0d8, sunInt: 2.65,
    hemiSky: 0x9ec7f0, hemiGround: 0x565a62, hemiInt: 0.82,
    fillCol: 0xa4c4eb, fillInt: 0.55,
    fogCol: 0x9bb7d4, fogDens: 0.0014,
    skyTop: 0x2b6cb8, skyMid: 0x68a2dc, skyHoriz: 0xcbe0f2,
    cloudDark: 0x7e99b8, cloudLit: 0xfff8ee,
    skylineCol: 0x67798e,
    hdrExp: 1.55, hdrTint: [0.92, 1.00, 1.12], hdrHoriz: [1.08, 1.02, 0.96],
    giScale: 1.65, emisScale: 0.14, pointScale: 0.15,
    exposure: 0.96, bloom: 0.18, godRay: 0.12, rimCol: 0xfff0d4, rimStr: 0.25,
    winGlow: 0.12, lampGlow: 0.15,
  },
  {
    h: 12.5,
    label: '正午',
    sunEl: 64, sunAz: 175,
    sunCol: 0xfffaf0, sunInt: 3.15,
    hemiSky: 0xbadbff, hemiGround: 0x62666e, hemiInt: 0.95,
    fillCol: 0xb0d0f8, fillInt: 0.62,
    fogCol: 0xaecae6, fogDens: 0.0011,
    skyTop: 0x2264b8, skyMid: 0x5ea2e8, skyHoriz: 0xd4e7f7,
    cloudDark: 0x8ea9c7, cloudLit: 0xffffff,
    skylineCol: 0x718398,
    hdrExp: 1.85, hdrTint: [0.96, 1.02, 1.10], hdrHoriz: [1.04, 1.03, 1.00],
    giScale: 1.50, emisScale: 0.08, pointScale: 0.05,
    exposure: 0.92, bloom: 0.14, godRay: 0.05, rimCol: 0xffffff, rimStr: 0.18,
    winGlow: 0.06, lampGlow: 0.08,
  },
  {
    h: 16.0,
    label: '午后',
    sunEl: 26, sunAz: 240,
    sunCol: 0xffd59e, sunInt: 2.85,
    hemiSky: 0x8fb2db, hemiGround: 0x4c4850, hemiInt: 0.72,
    fillCol: 0x92a8d4, fillInt: 0.48,
    fogCol: 0xa097a8, fogDens: 0.0018,
    skyTop: 0x2c4f8f, skyMid: 0x7a8bb5, skyHoriz: 0xf2c294,
    cloudDark: 0x6b6d8a, cloudLit: 0xffe2ba,
    skylineCol: 0x565a6e,
    hdrExp: 1.28, hdrTint: [0.98, 0.96, 0.96], hdrHoriz: [1.22, 0.95, 0.74],
    giScale: 2.15, emisScale: 0.30, pointScale: 0.35,
    exposure: 0.98, bloom: 0.24, godRay: 0.25, rimCol: 0xffcf8c, rimStr: 0.36,
    winGlow: 0.25, lampGlow: 0.45,
  },
  {
    h: 17.25, // 17:15 sunset preset
    label: '黄昏',
    sunEl: 11, sunAz: 256,
    sunCol: 0xff9b48, sunInt: 3.1,
    hemiSky: 0x996b99, hemiGround: 0x2c223c, hemiInt: 0.62,
    fillCol: 0x7066b8, fillInt: 0.56,
    fogCol: 0x734974, fogDens: 0.0031,
    skyTop: 0x1a2456, skyMid: 0x94487e, skyHoriz: 0xff9e54,
    cloudDark: 0x593469, cloudLit: 0xffbd75,
    skylineCol: 0x2c303f,
    hdrExp: 0.94, hdrTint: [1.02, 0.94, 0.86], hdrHoriz: [1.28, 0.86, 0.60],
    giScale: 2.75, emisScale: 0.85, pointScale: 0.85,
    exposure: 1.12, bloom: 0.38, godRay: 0.36, rimCol: 0xffa652, rimStr: 0.58,
    winGlow: 0.95, lampGlow: 1.35,
  },
  {
    h: 17.833, // 17:50 magic preset
    label: '逢魔',
    sunEl: 4.5, sunAz: 264,
    sunCol: 0xff6e52, sunInt: 2.3,
    hemiSky: 0x72589a, hemiGround: 0x211b36, hemiInt: 0.52,
    fillCol: 0x5c68b8, fillInt: 0.54,
    fogCol: 0x513b6e, fogDens: 0.0034,
    skyTop: 0x131b46, skyMid: 0x6b3a7e, skyHoriz: 0xff785a,
    cloudDark: 0x3b285c, cloudLit: 0xff9468,
    skylineCol: 0x222938,
    hdrExp: 0.66, hdrTint: [0.68, 0.80, 1.12], hdrHoriz: [1.18, 0.80, 0.62],
    giScale: 2.60, emisScale: 1.00, pointScale: 1.00,
    exposure: 1.18, bloom: 0.46, godRay: 0.28, rimCol: 0xff7c5c, rimStr: 0.64,
    winGlow: 1.35, lampGlow: 1.85,
  },
  {
    h: 18.417, // 18:25 bluehour preset
    label: '蓝调',
    sunEl: -3.5, sunAz: 270,
    sunCol: 0x7c8cf0, sunInt: 1.05,
    hemiSky: 0x3e5294, hemiGround: 0x16182c, hemiInt: 0.44,
    fillCol: 0x4c68c4, fillInt: 0.52,
    fogCol: 0x262e58, fogDens: 0.0036,
    skyTop: 0x0b102d, skyMid: 0x28366e, skyHoriz: 0x80568a,
    cloudDark: 0x1b244e, cloudLit: 0x7e6d9e,
    skylineCol: 0x161c2a,
    hdrExp: 0.38, hdrTint: [0.44, 0.60, 1.06], hdrHoriz: [0.74, 0.70, 0.94],
    giScale: 1.95, emisScale: 1.15, pointScale: 1.35,
    exposure: 1.16, bloom: 0.56, godRay: 0.08, rimCol: 0x7f9eff, rimStr: 0.48,
    winGlow: 1.75, lampGlow: 2.4,
  },
  {
    h: 21.0,
    label: '夜景',
    sunEl: -22, sunAz: 265,
    sunCol: 0x6f8ec8, sunInt: 0.22,
    hemiSky: 0x1e2b4d, hemiGround: 0x0d101c, hemiInt: 0.22,
    fillCol: 0x2f4370, fillInt: 0.20,
    fogCol: 0x0e1424, fogDens: 0.0024,
    skyTop: 0x080c1c, skyMid: 0x141d38, skyHoriz: 0x242e4d,
    cloudDark: 0x0f152a, cloudLit: 0x303f66,
    skylineCol: 0x0e1322,
    hdrExp: 0.16, hdrTint: [0.28, 0.40, 0.84], hdrHoriz: [0.42, 0.46, 0.76],
    giScale: 1.55, emisScale: 1.25, pointScale: 1.75,
    exposure: 1.08, bloom: 0.52, godRay: 0.0, rimCol: 0x6488d4, rimStr: 0.28,
    winGlow: 1.85, lampGlow: 2.5,
  },
];

export const WEATHER_PRESETS = {
  clear:     { label: '晴朗', defaultWet: 0.0,  defaultIntensity: 0.0,  skyDim: 1.06, sunDim: 1.08, fogBoost: 0.0,    bloomBoost: 0.0,  desat: 0.0  },
  afterrain: { label: '雨后', defaultWet: 0.78, defaultIntensity: 0.35, skyDim: 1.00, sunDim: 1.00, fogBoost: 0.0004, bloomBoost: 0.04, desat: 0.0  },
  rain:      { label: '降雨', defaultWet: 1.00, defaultIntensity: 0.72, skyDim: 0.62, sunDim: 0.24, fogBoost: 0.0042, bloomBoost: 0.10, desat: 0.22 },
  fog:       { label: '薄雾', defaultWet: 0.42, defaultIntensity: 0.68, skyDim: 0.78, sunDim: 0.32, fogBoost: 0.0185, bloomBoost: 0.14, desat: 0.16 },
  snow:      { label: '降雪', defaultWet: 0.28, defaultIntensity: 0.68, skyDim: 0.84, sunDim: 0.42, fogBoost: 0.0068, bloomBoost: 0.08, desat: 0.18 },
};

const _cA = new THREE.Color();
const _cB = new THREE.Color();
function lerpColorHex(a, b, t) {
  _cA.setHex(a);
  _cB.setHex(b);
  return _cA.lerp(_cB, t).getHex();
}
function lerpNum(a, b, t) { return a + (b - a) * t; }
function lerpVec3(a, b, t) {
  return [lerpNum(a[0], b[0], t), lerpNum(a[1], b[1], t), lerpNum(a[2], b[2], t)];
}

export function formatTodClock(hours) {
  const hNorm = ((hours % 24) + 24) % 24;
  const hh = Math.floor(hNorm);
  const mm = Math.floor((hNorm - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function sampleTOD(hours) {
  const h = ((hours % 24) + 24) % 24;
  let k0 = TOD_KEYS[TOD_KEYS.length - 1];
  let k1 = TOD_KEYS[0];
  let span = (k1.h + 24) - k0.h;
  let rel = h >= k0.h ? h - k0.h : (h + 24) - k0.h;

  for (let i = 0; i < TOD_KEYS.length - 1; i++) {
    if (h >= TOD_KEYS[i].h && h <= TOD_KEYS[i + 1].h) {
      k0 = TOD_KEYS[i];
      k1 = TOD_KEYS[i + 1];
      span = k1.h - k0.h;
      rel = h - k0.h;
      break;
    }
  }
  const t = span > 1e-4 ? THREE.MathUtils.smoothstep(rel / span, 0, 1) : 0;

  const elDeg = lerpNum(k0.sunEl, k1.sunEl, t);
  const azDeg = lerpNum(k0.sunAz, k1.sunAz, t);
  const el = THREE.MathUtils.degToRad(Math.max(elDeg, 4.0));
  const az = THREE.MathUtils.degToRad(azDeg);
  const sunDir = new THREE.Vector3(
    Math.cos(el) * Math.sin(az),
    Math.sin(el),
    Math.cos(el) * Math.cos(az),
  ).normalize();

  // Pick closest period name
  const periodLabel = t < 0.5 ? k0.label : k1.label;

  return {
    hours: h,
    clock: formatTodClock(h),
    label: `${periodLabel} ${formatTodClock(h)}`,
    sunDir,
    sunElDeg: elDeg,
    sunAzDeg: azDeg,
    sunColor: lerpColorHex(k0.sunCol, k1.sunCol, t),
    sunIntensity: lerpNum(k0.sunInt, k1.sunInt, t),
    hemiSky: lerpColorHex(k0.hemiSky, k1.hemiSky, t),
    hemiGround: lerpColorHex(k0.hemiGround, k1.hemiGround, t),
    hemiIntensity: lerpNum(k0.hemiInt, k1.hemiInt, t),
    fillColor: lerpColorHex(k0.fillCol, k1.fillCol, t),
    fillIntensity: lerpNum(k0.fillInt, k1.fillInt, t),
    fogColor: lerpColorHex(k0.fogCol, k1.fogCol, t),
    fogDensity: lerpNum(k0.fogDens, k1.fogDens, t),
    skyTop: lerpColorHex(k0.skyTop, k1.skyTop, t),
    skyMid: lerpColorHex(k0.skyMid, k1.skyMid, t),
    skyHorizon: lerpColorHex(k0.skyHoriz, k1.skyHoriz, t),
    cloudDark: lerpColorHex(k0.cloudDark, k1.cloudDark, t),
    cloudLit: lerpColorHex(k0.cloudLit, k1.cloudLit, t),
    skylineColor: lerpColorHex(k0.skylineCol, k1.skylineCol, t),
    outlineColor: 0x20152a,
    hdrExp: lerpNum(k0.hdrExp, k1.hdrExp, t),
    hdrTint: lerpVec3(k0.hdrTint, k1.hdrTint, t),
    hdrHoriz: lerpVec3(k0.hdrHoriz, k1.hdrHoriz, t),
    giScale: lerpNum(k0.giScale, k1.giScale, t),
    emisScale: lerpNum(k0.emisScale, k1.emisScale, t),
    pointScale: lerpNum(k0.pointScale, k1.pointScale, t),
    exposure: lerpNum(k0.exposure, k1.exposure, t),
    bloomStrength: lerpNum(k0.bloom, k1.bloom, t),
    godRayStrength: lerpNum(k0.godRay, k1.godRay, t),
    rimColor: lerpColorHex(k0.rimCol, k1.rimCol, t),
    rimStrength: lerpNum(k0.rimStr, k1.rimStr, t),
    windowGlow: lerpNum(k0.winGlow, k1.winGlow, t),
    lampGlow: lerpNum(k0.lampGlow, k1.lampGlow, t),
  };
}

/* ---------- Real-Time 3D Rain Streaks & Drifting Snowflakes ---------- */
function makeSnowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.45, 'rgba(235,244,255,0.62)');
  grad.addColorStop(1, 'rgba(220,235,255,0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWeatherFX(scene) {
  const group = new THREE.Group();
  group.name = 'WeatherFX';
  scene.add(group);

  // 1. 3D Falling Rain Streaks (camera-centered volume, works at 1:1 alley AND 260m city!)
  const RAIN_MAX = 1400;
  const rainPos = new Float32Array(RAIN_MAX * 2 * 3);
  const rainSeeds = new Float32Array(RAIN_MAX * 4); // x, y, z, speed
  const spanX = 24, spanY = 18, spanZ = 24;
  for (let i = 0; i < RAIN_MAX; i++) {
    rainSeeds[i * 4 + 0] = (Math.random() - 0.5) * spanX;
    rainSeeds[i * 4 + 1] = Math.random() * spanY;
    rainSeeds[i * 4 + 2] = (Math.random() - 0.5) * spanZ;
    rainSeeds[i * 4 + 3] = 13.0 + Math.random() * 6.0;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xc8dcff,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  group.add(rainLines);

  // 2. 3D Drifting Snowflakes
  const SNOW_MAX = 1200;
  const snowPos = new Float32Array(SNOW_MAX * 3);
  const snowSeeds = new Float32Array(SNOW_MAX * 4); // x, y, z, phase
  for (let i = 0; i < SNOW_MAX; i++) {
    snowSeeds[i * 4 + 0] = (Math.random() - 0.5) * spanX;
    snowSeeds[i * 4 + 1] = Math.random() * spanY;
    snowSeeds[i * 4 + 2] = (Math.random() - 0.5) * spanZ;
    snowSeeds[i * 4 + 3] = Math.random() * Math.PI * 2;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snowMat = new THREE.PointsMaterial({
    map: makeSnowTexture(),
    color: 0xeef5ff,
    size: 0.14,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.frustumCulled = false;
  snowPoints.visible = false;
  group.add(snowPoints);

  let mode = 'afterrain';
  let intensity = 0.35;

  function setWeather(nextMode, nextIntensity) {
    mode = nextMode;
    intensity = THREE.MathUtils.clamp(nextIntensity, 0, 1);
    rainLines.visible = mode === 'rain' && intensity > 0.02;
    snowPoints.visible = mode === 'snow' && intensity > 0.02;
  }

  function update(dt, elapsed, camPos, scaleFactor = 1.0) {
    const s = scaleFactor; // 1.0 in 1:1 alley, ~2.8 in wide overview
    if (rainLines.visible) {
      const count = Math.floor(RAIN_MAX * (0.2 + 0.8 * intensity));
      rainGeo.setDrawRange(0, count * 2);
      rainMat.opacity = 0.18 + 0.34 * intensity;
      const windX = 1.6 * intensity;
      const streakLen = (0.38 + 0.32 * intensity) * Math.min(s, 1.8);
      const halfX = (spanX * s) * 0.5;
      const maxY = spanY * s;
      const halfZ = (spanZ * s) * 0.5;

      for (let i = 0; i < count; i++) {
        const idx = i * 4;
        const spd = rainSeeds[idx + 3] * (0.85 + 0.35 * intensity);
        rainSeeds[idx + 1] -= spd * dt;
        rainSeeds[idx + 0] += windX * dt;
        if (rainSeeds[idx + 1] < 0) {
          rainSeeds[idx + 1] = spanY;
          rainSeeds[idx + 0] = (Math.random() - 0.5) * spanX;
          rainSeeds[idx + 2] = (Math.random() - 0.5) * spanZ;
        }
        const wx = camPos.x + ((((rainSeeds[idx + 0] * s) + halfX) % (halfX * 2) + halfX * 2) % (halfX * 2)) - halfX;
        const wy = Math.max(0.05, (camPos.y - 2.0) + (rainSeeds[idx + 1] / spanY) * maxY);
        const wz = camPos.z + ((((rainSeeds[idx + 2] * s) + halfZ) % (halfZ * 2) + halfZ * 2) % (halfZ * 2)) - halfZ;

        const p = i * 6;
        rainPos[p + 0] = wx;
        rainPos[p + 1] = wy;
        rainPos[p + 2] = wz;
        rainPos[p + 3] = wx - windX * 0.025 * streakLen;
        rainPos[p + 4] = wy + streakLen;
        rainPos[p + 5] = wz;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }

    if (snowPoints.visible) {
      const count = Math.floor(SNOW_MAX * (0.18 + 0.82 * intensity));
      snowGeo.setDrawRange(0, count);
      snowMat.size = (0.09 + 0.07 * intensity) * Math.min(s, 2.0);
      snowMat.opacity = 0.55 + 0.35 * intensity;
      const halfX = (spanX * s) * 0.5;
      const maxY = spanY * s;
      const halfZ = (spanZ * s) * 0.5;

      for (let i = 0; i < count; i++) {
        const idx = i * 4;
        const ph = snowSeeds[idx + 3];
        snowSeeds[idx + 1] -= (1.1 + 0.9 * intensity) * dt;
        snowSeeds[idx + 0] += Math.sin(elapsed * 0.9 + ph) * 0.45 * dt;
        snowSeeds[idx + 2] += Math.cos(elapsed * 0.7 + ph * 1.3) * 0.35 * dt;
        if (snowSeeds[idx + 1] < 0) {
          snowSeeds[idx + 1] = spanY;
          snowSeeds[idx + 0] = (Math.random() - 0.5) * spanX;
          snowSeeds[idx + 2] = (Math.random() - 0.5) * spanZ;
        }
        const wx = camPos.x + ((((snowSeeds[idx + 0] * s) + halfX) % (halfX * 2) + halfX * 2) % (halfX * 2)) - halfX;
        const wy = Math.max(0.08, (camPos.y - 2.0) + (snowSeeds[idx + 1] / spanY) * maxY);
        const wz = camPos.z + ((((snowSeeds[idx + 2] * s) + halfZ) % (halfZ * 2) + halfZ * 2) % (halfZ * 2)) - halfZ;
        snowPos[i * 3 + 0] = wx;
        snowPos[i * 3 + 1] = wy;
        snowPos[i * 3 + 2] = wz;
      }
      snowGeo.attributes.position.needsUpdate = true;
    }
  }

  return { setWeather, update };
}
