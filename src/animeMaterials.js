import * as THREE from 'three';
import {
  FACADE_STYLES,
  generateAsphaltPBR,
  generateFacadePBR,
  generateKawaraNormal,
  generateShopfrontPBR,
  generateSidewalkPBR,
} from './pbrTextures.js';

/* =========================================================
 *  二次元映画風・黄昏 PBR 着色器、PMREM 环境光与雨后湿地反射
 *  融合 Saltline (1.42MB 3A FPS) 的 PBR + onBeforeCompile + HDR 技法
 * ========================================================= */

export const MOODS = {
  sunset: {
    label: '黄昏 17:15',
    sunDir: new THREE.Vector3(-0.78, 0.22, -0.58).normalize(),
    sunColor: 0xffb366,
    sunIntensity: 3.1,
    hemiSky: 0xffa882,
    hemiGround: 0x3b2f52,
    hemiIntensity: 1.05,
    fillColor: 0x6f84db,
    fillIntensity: 0.65,
    fogColor: 0xd97d68,
    fogDensity: 0.0024,
    skyTop: 0x192a66,
    skyMid: 0xc2546c,
    skyHorizon: 0xffab57,
    cloudDark: 0x45305e,
    cloudLit: 0xffcf88,
    skylineColor: 0x5d4166,
    windowGlow: 0.95,
    lampGlow: 1.25,
    bloomStrength: 0.38,
    outlineColor: 0x261529,
    exposure: 1.15,
    rimColor: 0xffad60,
    rimStrength: 0.26,
  },
  magic: {
    label: '逢魔 17:50',
    sunDir: new THREE.Vector3(-0.82, 0.11, -0.56).normalize(),
    sunColor: 0xff704d,
    sunIntensity: 2.55,
    hemiSky: 0xc45d7e,
    hemiGround: 0x241d3d,
    hemiIntensity: 0.85,
    fillColor: 0x5c72cf,
    fillIntensity: 0.58,
    fogColor: 0x874063,
    fogDensity: 0.0028,
    skyTop: 0x111a47,
    skyMid: 0x852d59,
    skyHorizon: 0xeb6742,
    cloudDark: 0x2e1c47,
    cloudLit: 0xff8a61,
    skylineColor: 0x39254c,
    windowGlow: 1.75,
    lampGlow: 1.85,
    bloomStrength: 0.48,
    outlineColor: 0x1b1024,
    exposure: 1.15,
    rimColor: 0xff7b59,
    rimStrength: 0.32,
  },
  bluehour: {
    label: '蓝调 18:30',
    sunDir: new THREE.Vector3(-0.84, 0.05, -0.54).normalize(),
    sunColor: 0x8fa8ff,
    sunIntensity: 1.15,
    hemiSky: 0x4360ad,
    hemiGround: 0x15162b,
    hemiIntensity: 0.82,
    fillColor: 0xff9b59,
    fillIntensity: 0.4,
    fogColor: 0x28396b,
    fogDensity: 0.0032,
    skyTop: 0x09102e,
    skyMid: 0x20376e,
    skyHorizon: 0x694c7a,
    cloudDark: 0x172245,
    cloudLit: 0x8c688f,
    skylineColor: 0x1b2447,
    windowGlow: 2.45,
    lampGlow: 2.4,
    bloomStrength: 0.55,
    outlineColor: 0x100f21,
    exposure: 1.18,
    rimColor: 0x7a96ff,
    rimStrength: 0.24,
  },
};

/* ---------- Makoto Shinkai Style HDR Anime Sunset Sky Dome ---------- */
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
    toneMapped: false,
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

        // Rich multi-stop twilight sky
        vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
        sky = mix(sky, uTop, smoothstep(0.22, 0.80, h));

        // HDR Sun glow & blazing sun disc (> 1.0 triggers golden Bloom!)
        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        sky += uCloudLit * pow(sunAmt, 4.5) * 0.52;
        sky += vec3(1.5, 1.25, 0.85) * pow(sunAmt, 36.0) * 1.15;
        float disc = smoothstep(0.9968, 0.9985, sunAmt);
        sky = mix(sky, vec3(3.2, 2.75, 1.95), disc);

        // Layered Makoto Shinkai painted cumulus clouds
        if (d.y > 0.015) {
          vec2 uv = d.xz / (d.y + 0.14) * 0.78;
          uv.x += uTime * 0.006;
          uv.y -= uTime * 0.0025;

          float n1 = fbm(uv * 1.35);
          float n2 = fbm(uv * 2.8 + vec2(3.1, 1.7));
          float density = n1 * 0.70 + n2 * 0.30;

          float mask = smoothstep(0.47, 0.63, density) * smoothstep(0.015, 0.13, d.y) * (1.0 - smoothstep(0.68, 0.96, d.y));
          // Volumetric cloud lighting: cool violet base, fiery backlit peach-gold top rim
          float rim = smoothstep(0.45, 0.76, density + sunAmt * 0.26);
          vec3 cloudCol = mix(uCloudDark, uCloudLit, clamp(rim * 0.88 + pow(sunAmt, 2.8) * 0.52, 0.0, 1.0));
          // Silver-gold lining along edges facing the sun
          float silver = (1.0 - smoothstep(0.50, 0.68, density)) * pow(sunAmt, 5.0);
          cloudCol += vec3(1.85, 1.35, 0.78) * silver * 0.95;

          sky = mix(sky, cloudCol, mask * 0.86);
        }

        // Warm horizon atmospheric scatter
        float horizonGlow = exp(-abs(d.y) * 11.0);
        sky = mix(sky, uHorizon * 1.15, horizonGlow * 0.42);

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 24), mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/* ---------- Bake Live Sunset Sky into PMREM HDR IBL Environment Map ---------- */
export function bakeSkyEnvMap(renderer, skyMesh) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const clone = new THREE.Mesh(skyMesh.geometry, skyMesh.material);
  envScene.add(clone);
  const envRT = pmrem.fromScene(envScene, 0.04, 0.1, 1000);
  pmrem.dispose();
  return envRT;
}

/* ---------- Saltline-style Building Shader Injection (Ground AO + Weathering + Sunset Rim) ---------- */
function injectBuildingPBR(mat, bldUniforms) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, bldUniforms);
    shader.vertexShader =
      `varying vec3 vBWorldPos;\nvarying vec3 vBWorldNorm;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vBWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vBWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader =
      `uniform vec3 uSunDirW;
       uniform vec3 uRimCol;
       uniform float uRimStr;
       uniform float uAOOn;
       varying vec3 vBWorldPos;
       varying vec3 vBWorldNorm;\n` +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `// Ground-contact Ambient Occlusion & rain-splash dampness near sidewalk
         float gAO = mix(0.64, 1.0, smoothstep(0.0, 2.3, vBWorldPos.y));
         float hGrad = mix(0.92, 1.06, smoothstep(0.0, 18.0, vBWorldPos.y));
         gl_FragColor.rgb *= mix(1.0, gAO * hGrad, uAOOn);

         // Makoto Shinkai golden-hour grazing rim light on sunlit edges
         vec3 viewDirW = normalize(cameraPosition - vBWorldPos);
         float fres = pow(1.0 - max(dot(normalize(vBWorldNorm), viewDirW), 0.0), 3.0);
         float sunSide = smoothstep(-0.2, 0.75, dot(normalize(vBWorldNorm), normalize(uSunDirW)));
         gl_FragColor.rgb += uRimCol * fres * sunSide * uRimStr * smoothstep(1.0, 6.0, vBWorldPos.y);
         #include <dithering_fragment>`
      );
  };
  mat.customProgramCacheKey = () => 'shimokita-bld-pbr-1';
  return mat;
}

/* ---------- Saltline apron_wet Style Wet Road + Real-Time Planar Reflection Shader ---------- */
function createWetRoadMaterial(baseHex, asphaltPBR, roadUniforms, keySuffix) {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseHex),
    map: asphaltPBR.map,
    normalMap: asphaltPBR.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.72,
    metalness: 0.05,
    envMapIntensity: 1.25,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, roadUniforms);
    shader.vertexShader =
      `varying vec3 vGWorld;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vGWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader =
      `uniform float uTime;
       uniform float uWetness;
       uniform float uReflOn;
       uniform sampler2D uRefl;
       uniform mat4 uReflMatrix;
       uniform vec3 uSunDirW;
       uniform vec3 uSunColW;
       varying vec3 vGWorld;

       float shHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
       float shNoise(vec2 p) {
         vec2 i = floor(p), f = fract(p);
         f = f * f * (3.0 - 2.0 * f);
         return mix(
           mix(shHash(i), shHash(i + vec2(1.0, 0.0)), f.x),
           mix(shHash(i + vec2(0.0, 1.0)), shHash(i + vec2(1.0, 1.0)), f.x),
           f.y
         );
       }
       float shFbm(vec2 p) {
         return shNoise(p) * 0.55 + shNoise(p * 2.13 + 3.1) * 0.30 + shNoise(p * 4.37 + 7.4) * 0.15;
       }\n` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           float pN = shFbm(vGWorld.xz * 0.085);
           float gPuddle = smoothstep(0.60 - uWetness * 0.30, 0.44 - uWetness * 0.25, pN) * uWetness;
           float gDamp = smoothstep(0.75, 0.35, pN) * uWetness;
           // Wet asphalt darkens physically (absorbs diffuse, boosts specular!)
           diffuseColor.rgb *= mix(1.0, 0.56, max(gPuddle, gDamp * 0.55));`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = mix(roughness, 0.055, gPuddle);
           roughnessFactor = mix(roughnessFactor, 0.26, gDamp * (1.0 - gPuddle));`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           // Real-time planar reflection in puddles & damp sheen (Saltline zb + apron_wet!)
           if (uReflOn > 0.5 && uWetness > 0.05) {
             vec4 rProj = uReflMatrix * vec4(vGWorld, 1.0);
             vec2 rUv = rProj.xy / max(rProj.w, 0.0001);
             // Subtle micro-ripple distortion on puddle water surface
             vec2 rip = vec2(
               sin(vGWorld.x * 2.4 + uTime * 1.4) * 0.0018,
               cos(vGWorld.z * 2.2 - uTime * 1.1) * 0.0018
             ) * (0.4 + gPuddle * 0.6);
             vec2 sUv = clamp(rUv + rip, vec2(0.002), vec2(0.998));
             vec3 reflCol = texture2D(uRefl, sUv).rgb;
             vec3 vDir = normalize(cameraPosition - vGWorld);
             float fresnel = 0.12 + 0.88 * pow(1.0 - max(vDir.y, 0.0), 3.2);
             float reflMask = clamp(gPuddle * 0.92 + gDamp * 0.26, 0.0, 1.0) * fresnel;
             reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, reflCol, reflMask);
           }
           // Stretched golden sunset glint along wet road
           vec3 vDir2 = normalize(cameraPosition - vGWorld);
           vec3 halfV = normalize(normalize(uSunDirW) + vDir2);
           float sunGlint = pow(max(halfV.y, 0.0), mix(18.0, 90.0, gPuddle));
           reflectedLight.directSpecular += uSunColW * sunGlint * (0.18 + gPuddle * 0.75) * uWetness;`
        );
  };
  mat.customProgramCacheKey = () => `shimokita-wet-road-${keySuffix}`;
  return mat;
}

/* ---------- Master Material Library ---------- */
export function createMaterialLibrary(mood, planarTarget, planarMatrix) {
  const bldUniforms = {
    uSunDirW: { value: mood.sunDir.clone() },
    uRimCol: { value: new THREE.Color(mood.rimColor) },
    uRimStr: { value: mood.rimStrength },
    uAOOn: { value: 1.0 },
  };

  const roadUniforms = {
    uTime: { value: 0 },
    uWetness: { value: 0.78 },
    uReflOn: { value: 1.0 },
    uRefl: { value: planarTarget.texture },
    uReflMatrix: { value: planarMatrix },
    uSunDirW: { value: mood.sunDir.clone() },
    uSunColW: { value: new THREE.Color(mood.sunColor) },
  };

  const facades = {};
  const litMaterials = [];

  for (const [key, cfg] of Object.entries(FACADE_STYLES)) {
    const pbr = generateFacadePBR(cfg);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: pbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.14,
      emissive: new THREE.Color(0xffb866),
      emissiveMap: pbr.emissiveMap,
      emissiveIntensity: mood.windowGlow,
      envMapIntensity: 1.35,
    });
    injectBuildingPBR(mat, bldUniforms);
    facades[key] = mat;
    litMaterials.push(mat);
  }

  // 1F Shopfront PBR
  const sfPBR = generateShopfrontPBR();
  const shopfrontMat = new THREE.MeshStandardMaterial({
    map: sfPBR.map,
    normalMap: sfPBR.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: sfPBR.roughnessMap,
    roughness: 1.0,
    metalness: 0.12,
    emissive: new THREE.Color(0xffb866),
    emissiveMap: sfPBR.emissiveMap,
    emissiveIntensity: mood.windowGlow * 1.35,
    envMapIntensity: 1.4,
  });
  injectBuildingPBR(shopfrontMat, bldUniforms);
  litMaterials.push(shopfrontMat);

  // Kawara tile & flat concrete roofs
  const kawaraNormal = generateKawaraNormal();
  const roofs = {
    flat: new THREE.MeshStandardMaterial({ color: 0x877e86, roughness: 0.88, metalness: 0.04 }),
    kawaraBlue: new THREE.MeshStandardMaterial({ color: 0x455470, normalMap: kawaraNormal, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.45, metalness: 0.12 }),
    kawaraRed: new THREE.MeshStandardMaterial({ color: 0x99443d, normalMap: kawaraNormal, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.50, metalness: 0.08 }),
    kawaraDark: new THREE.MeshStandardMaterial({ color: 0x3b384a, normalMap: kawaraNormal, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.42, metalness: 0.15 }),
  };

  const skylineMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(mood.skylineColor),
    roughness: 0.92,
    metalness: 0.05,
    envMapIntensity: 0.4,
  });

  const outlineMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(mood.outlineColor),
    transparent: true,
    opacity: 0.34,
  });

  // Wet PBR Road & Sidewalk materials
  const asphaltPBR = generateAsphaltPBR();
  const sidewalkPBR = generateSidewalkPBR();

  const roadMat = createWetRoadMaterial(0x7c788a, asphaltPBR, roadUniforms, 'asphalt');
  const shoppingRoadMat = createWetRoadMaterial(0x9e827d, asphaltPBR, roadUniforms, 'shopping');
  const promenadeMat = createWetRoadMaterial(0xb5a193, sidewalkPBR, roadUniforms, 'promenade');

  const groundMat = new THREE.MeshStandardMaterial({
    color: 0xa69b99,
    map: sidewalkPBR.map,
    normalMap: sidewalkPBR.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 0.72,
    metalness: 0.04,
  });

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xaba19e, roughness: 0.82, metalness: 0.05 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x323442, roughness: 0.36, metalness: 0.72 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x696166, roughness: 0.78, metalness: 0.08 });
  const cableMat = new THREE.LineBasicMaterial({ color: 0x1c1321, transparent: true, opacity: 0.82 });

  // HDR emissive streetlamp bulb (> 1.0 triggers golden Bloom!)
  const lampBulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.0, 1.1), toneMapped: false });

  // Trees
  const foliageA = new THREE.MeshStandardMaterial({ color: 0x528249, roughness: 0.82, metalness: 0.0 });
  const foliageB = new THREE.MeshStandardMaterial({ color: 0x73994d, roughness: 0.78, metalness: 0.0 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4136, roughness: 0.92, metalness: 0.0 });

  // Canvas awnings
  const awningMats = [0xc24236, 0x2f6375, 0xcf8230, 0x436e4d, 0x943746, 0x354770].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78, metalness: 0.04 })
  );

  // Vending machine (HDR emissive drink panel!)
  const vendTex = createVendingTexture();
  const vendEmisMat = new THREE.MeshStandardMaterial({
    map: vendTex,
    emissive: new THREE.Color(0xfff0d4),
    emissiveMap: vendTex,
    emissiveIntensity: mood.lampGlow * 1.05,
    roughness: 0.25,
    metalness: 0.35,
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
    groundMat,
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
    bldUniforms,
    roadUniforms,
  };
}

function createVendingTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 192;
  const g = c.getContext('2d');
  g.fillStyle = '#f2ede4';
  g.fillRect(0, 0, 128, 192);
  g.fillStyle = '#d9483b';
  g.fillRect(0, 0, 128, 28);
  g.fillStyle = '#fff6dc';
  g.fillRect(10, 34, 108, 92);
  const drinkCols = ['#e65545', '#4ba3d9', '#f2b84b', '#66b868', '#ffffff', '#e87fa0'];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 6; col++) {
      g.fillStyle = drinkCols[(row * 3 + col) % drinkCols.length];
      g.fillRect(16 + col * 16, 42 + row * 28, 11, 20);
    }
  }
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
    chars.forEach((ch, idx) => g.fillText(ch, c.width / 2, 16 + step * (idx + 0.5)));
  } else {
    g.font = `700 40px "Zen Kaku Gothic New", "Noto Sans JP", "Noto Sans SC", sans-serif`;
    g.fillText(chars.join(''), c.width / 2, c.height / 2 + 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0xffdfa8),
    emissiveMap: tex,
    emissiveIntensity: mood.lampGlow * 0.72,
    roughness: 0.32,
    metalness: 0.1,
  });
  signCache.set(key, mat);
  return mat;
}

export function updateSignGlow(intensity) {
  for (const mat of signCache.values()) {
    mat.emissiveIntensity = intensity * 0.72;
  }
}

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
