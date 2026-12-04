import * as THREE from 'three';
import {
  FACADE_STYLES,
  createContactShadowTexture,
  generateAnimeLeafTextures,
  generateAsphaltPBR,
  generateAwningMaterials,
  generateFacadePBR,
  generateKawaraNormal,
  generateNorenMaterials,
  generateShopfrontPBR,
  generateSidewalkPBR,
} from './pbrTextures.js';

/* =========================================================
 *  v4 标杆级 Web PBR 动漫映画管线
 *  - 视差 3D 假室内 (Interior Mapping Shader)
 *  - 动漫透光叶片树冠 (Subsurface Backlight + GPU Wind Sway)
 *  - 扩散雨滴涟漪 + 5 点粗糙度模糊倒影
 *  - 随风轻摆日式暖帘 (のれん)
 * ========================================================= */

export const MOODS = {
  sunset: {
    label: '黄昏 17:15',
    sunDir: new THREE.Vector3(-0.78, 0.22, -0.58).normalize(),
    sunColor: 0xffb366,
    sunIntensity: 3.15,
    hemiSky: 0xffa882,
    hemiGround: 0x3b2f52,
    hemiIntensity: 1.02,
    fillColor: 0x6f84db,
    fillIntensity: 0.62,
    fogColor: 0xd97d68,
    fogDensity: 0.0023,
    skyTop: 0x192a66,
    skyMid: 0xc2546c,
    skyHorizon: 0xffab57,
    cloudDark: 0x45305e,
    cloudLit: 0xffcf88,
    skylineColor: 0x5d4166,
    windowGlow: 0.90,
    lampGlow: 1.25,
    bloomStrength: 0.36,
    godRayStrength: 0.32,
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
    windowGlow: 1.65,
    lampGlow: 1.85,
    bloomStrength: 0.46,
    godRayStrength: 0.38,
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
    windowGlow: 2.35,
    lampGlow: 2.4,
    bloomStrength: 0.54,
    godRayStrength: 0.16,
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

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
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

        vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
        sky = mix(sky, uTop, smoothstep(0.22, 0.80, h));

        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        sky += uCloudLit * pow(sunAmt, 4.5) * 0.52;
        sky += vec3(1.5, 1.25, 0.85) * pow(sunAmt, 36.0) * 1.15;
        float disc = smoothstep(0.9968, 0.9985, sunAmt);
        sky = mix(sky, vec3(3.2, 2.75, 1.95), disc);

        if (d.y > 0.015) {
          vec2 uv = d.xz / (d.y + 0.14) * 0.78;
          uv.x += uTime * 0.006;
          uv.y -= uTime * 0.0025;

          float n1 = fbm(uv * 1.35);
          float n2 = fbm(uv * 2.8 + vec2(3.1, 1.7));
          float density = n1 * 0.70 + n2 * 0.30;

          float mask = smoothstep(0.47, 0.63, density) * smoothstep(0.015, 0.13, d.y) * (1.0 - smoothstep(0.68, 0.96, d.y));
          float rim = smoothstep(0.45, 0.76, density + sunAmt * 0.26);
          vec3 cloudCol = mix(uCloudDark, uCloudLit, clamp(rim * 0.88 + pow(sunAmt, 2.8) * 0.52, 0.0, 1.0));
          float silver = (1.0 - smoothstep(0.50, 0.68, density)) * pow(sunAmt, 5.0);
          cloudCol += vec3(1.85, 1.35, 0.78) * silver * 0.95;

          sky = mix(sky, cloudCol, mask * 0.86);
        }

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

/* ---------- Bake Live Sunset Sky into PMREM HDR IBL ---------- */
export function bakeSkyEnvMap(renderer, skyMesh) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(skyMesh.geometry, skyMesh.material));
  const envRT = pmrem.fromScene(envScene, 0.04, 0.1, 1000);
  pmrem.dispose();
  return envRT;
}

/* ---------- Building Shader Injection: 3D Parallax Interior Mapping + Ground AO + Sunset Rim ---------- */
export function injectBuildingPBR(mat, bldUniforms, winCols, winRows, isShop = false) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, bldUniforms);
    shader.uniforms.uWinCols = { value: winCols };
    shader.uniforms.uWinRows = { value: winRows };
    shader.uniforms.uIsShop = { value: isShop ? 1.0 : 0.0 };

    shader.vertexShader =
      `varying vec3 vBWorldPos;
       varying vec3 vBWorldNorm;
       varying vec2 vIntUv;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vBWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vBWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
         vIntUv = uv;`
      );

    shader.fragmentShader =
      `uniform vec3 uSunDirW;
       uniform vec3 uRimCol;
       uniform float uRimStr;
       uniform float uAOOn;
       uniform float uInteriorOn;
       uniform float uWinGlow;
       uniform float uWinCols;
       uniform float uWinRows;
       uniform float uIsShop;
       varying vec3 vBWorldPos;
       varying vec3 vBWorldNorm;
       varying vec2 vIntUv;

       float imHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

       // Analytical Ray-Box 3D Parallax Interior Mapping (Spider-Man / AAA city technique!)
       vec3 evalParallaxRoom(vec2 uv, vec3 wPos, vec3 wNorm) {
         vec3 N = normalize(wNorm);
         vec3 T = normalize(vec3(N.z, 0.0, -N.x) + vec3(1e-4, 0.0, 0.0));
         vec3 B = vec3(0.0, 1.0, 0.0);
         vec3 V = normalize(wPos - cameraPosition);

         // Ray in room-local space (+Z goes INTO the room)
         vec3 ray = vec3(dot(V, T), dot(V, B), max(0.06, -dot(V, N)));

         vec2 grid = vec2(uWinCols, uWinRows);
         vec2 cellId = floor(uv * grid) + floor(wPos.xz * 0.08);
         vec2 cellUv = fract(uv * grid);
         // Remap inner pane to [-1, 1] room aperture
         vec2 p = clamp((cellUv - 0.5) * 2.25, vec2(-0.98), vec2(0.98));

         float depth = uIsShop > 0.5 ? 1.85 : 1.45;
         float tx = (ray.x > 0.0 ? (1.0 - p.x) : (-1.0 - p.x)) / (abs(ray.x) > 1e-4 ? ray.x : 1e-4);
         float ty = (ray.y > 0.0 ? (1.0 - p.y) : (-1.0 - p.y)) / (abs(ray.y) > 1e-4 ? ray.y : 1e-4);
         float tz = depth / ray.z;

         float tMin = min(min(tx, ty), tz);
         vec3 hit = vec3(p, 0.0) + ray * tMin;

         float seed = imHash(cellId);
         float lit = uIsShop > 0.5 ? 1.0 : step(0.58, seed);

         // Room color palette varies subtly per apartment/shop
         vec3 wallTint = mix(vec3(0.88, 0.82, 0.72), vec3(0.80, 0.85, 0.88), fract(seed * 7.3));
         vec3 floorCol = vec3(0.36, 0.24, 0.18);
         vec3 ceilCol  = vec3(0.92, 0.88, 0.82);

         vec3 roomCol;
         float depthAO = mix(1.0, 0.45, clamp(hit.z / depth, 0.0, 1.0));

         if (tMin == tz) {
           // Back wall: vertical lamp falloff + subtle furniture / bookshelf / poster silhouette
           vec2 bw = hit.xy * 0.5 + 0.5;
           float shelf = step(bw.y, 0.34 + 0.14 * sin(bw.x * 12.0 + seed * 20.0));
           float poster = step(0.52, bw.y) * step(bw.y, 0.80) * step(0.32, bw.x) * step(bw.x, 0.68);
           roomCol = wallTint * mix(1.0, 0.42, shelf * 0.7) * mix(1.0, 0.75, poster * step(0.5, fract(seed * 13.0)));
           roomCol *= (0.65 + 0.55 * bw.y);
         } else if (tMin == ty) {
           if (ray.y > 0.0) {
             // Ceiling with glowing Japanese square ceiling lamp (シーリングライト)!
             vec2 cu = vec2(hit.x * 0.5 + 0.5, hit.z / depth);
             float lamp = smoothstep(0.28, 0.12, length((cu - vec2(0.5, 0.48)) * vec2(1.0, 1.3)));
             roomCol = mix(ceilCol * 0.72, vec3(2.4, 2.05, 1.45), lamp * lit);
           } else {
             // Hardwood / tatami floor with subtle warm pool under lamp
             float pool = smoothstep(0.65, 0.05, length(vec2(hit.x, hit.z - depth * 0.48)));
             roomCol = floorCol * (0.65 + 0.75 * pool * lit);
           }
         } else {
           // Left / right side walls
           float hShade = 0.55 + 0.45 * (hit.y * 0.5 + 0.5);
           roomCol = wallTint * 0.80 * hShade;
         }

         roomCol *= depthAO;
         // Lit rooms glow warmly; unlit rooms stay deep moody twilight interior
         vec3 litColor = roomCol * vec3(1.25, 0.92, 0.62) * (0.45 + uWinGlow * 0.62);
         vec3 darkColor = roomCol * vec3(0.14, 0.16, 0.26);
         return mix(darkColor, litColor, lit);
       }\n` +
      shader.fragmentShader
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           // Glass pixels have roughnessMap < 0.16 -> inject true 3D parallax interior depth!
           if (uInteriorOn > 0.5 && roughnessFactor < 0.16) {
             vec3 room = evalParallaxRoom(vIntUv, vBWorldPos, vBWorldNorm);
             vec3 vDirI = normalize(cameraPosition - vBWorldPos);
             float glassFres = pow(1.0 - max(dot(normalize(vBWorldNorm), vDirI), 0.0), 3.0);
             // Straight-on looks deep into 3D parallax room; grazing angles reflect sunset sky!
             totalEmissiveRadiance = mix(totalEmissiveRadiance * 0.35 + room, totalEmissiveRadiance * 0.25, glassFres * 0.78);
           }`
        )
        .replace(
          '#include <dithering_fragment>',
          `float gAO = mix(0.56, 1.0, smoothstep(0.0, 3.2, vBWorldPos.y));
           float hGrad = mix(0.90, 1.08, smoothstep(0.0, 16.0, vBWorldPos.y));
           gl_FragColor.rgb *= mix(1.0, gAO * hGrad, uAOOn);

           vec3 viewDirW = normalize(cameraPosition - vBWorldPos);
           float fres = pow(1.0 - max(dot(normalize(vBWorldNorm), viewDirW), 0.0), 2.8);
           float sunSide = smoothstep(-0.15, 0.75, dot(normalize(vBWorldNorm), normalize(uSunDirW)));
           gl_FragColor.rgb += uRimCol * fres * sunSide * uRimStr * smoothstep(1.2, 7.0, vBWorldPos.y);
           #include <dithering_fragment>`
        );
  };
  mat.customProgramCacheKey = () => `shimokita-bld-im-v4-${winCols}-${winRows}-${isShop ? 1 : 0}`;
  return mat;
}

/* ---------- Organic Multi-Scale Wet Surface + Concentric Raindrop Ripples + 5-Tap Blur ---------- */
function createWetSurfaceMaterial(baseHex, pbrTex, roadUniforms, opts) {
  const { keySuffix, isSidewalk = false, baseRough = 0.82 } = opts;
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseHex),
    map: pbrTex.map,
    normalMap: pbrTex.normalMap,
    normalScale: new THREE.Vector2(isSidewalk ? 0.75 : 1.05, isSidewalk ? 0.75 : 1.05),
    roughness: baseRough,
    metalness: 0.03,
    envMapIntensity: isSidewalk ? 0.85 : 1.15,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, roadUniforms);
    shader.uniforms.uIsSidewalk = { value: isSidewalk ? 1.0 : 0.0 };

    shader.vertexShader =
      `attribute float aRoadEdge;
       varying vec3 vGWorld;
       varying float vRoadEdge;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vGWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vRoadEdge = aRoadEdge;`
      );

    shader.fragmentShader =
      `uniform float uTime;
       uniform float uWetness;
       uniform float uReflOn;
       uniform float uIsSidewalk;
       uniform sampler2D uRefl;
       uniform mat4 uReflMatrix;
       uniform vec3 uSunDirW;
       uniform vec3 uSunColW;
       varying vec3 vGWorld;
       varying float vRoadEdge;

       float shHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
       vec2 shHash2(vec2 p) { return vec2(shHash(p), shHash(p + vec2(37.2, 17.9))); }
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
         return shNoise(p) * 0.52 + shNoise(p * 2.13 + 3.1) * 0.28 + shNoise(p * 4.37 + 7.4) * 0.14 + shNoise(p * 8.9 + 1.2) * 0.06;
       }

       // Expanding concentric post-rain waterdrop ripples in puddles!
       vec2 rainRippleGrad(vec2 wp, float t) {
         vec2 g = vec2(0.0);
         for (int layer = 0; layer < 2; layer++) {
           vec2 p = wp * (layer == 0 ? 0.55 : 0.92) + vec2(float(layer) * 11.7);
           vec2 id = floor(p);
           vec2 f = fract(p) - 0.5;
           vec2 rnd = shHash2(id);
           float age = fract(t * (0.28 + rnd.x * 0.22) + rnd.y);
           // Only ~40% of cells actively dropping at any moment (gentle post-shower feel)
           float isOn = step(0.55, shHash(id + floor(t * 0.28 + rnd.y)));
           vec2 d = f - (rnd - 0.5) * 0.55;
           float dist = length(d);
           float ringR = age * 0.48;
           float ring = sin((dist - ringR) * 44.0) * exp(-abs(dist - ringR) * 18.0) * (1.0 - age) * isOn;
           g += normalize(d + vec2(1e-4)) * ring;
         }
         return g;
       }\n` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           vec2 wp = vGWorld.xz * 0.062;
           vec2 warp = vec2(shFbm(wp + vec2(1.7, 9.2)), shFbm(wp + vec2(8.3, 2.8))) - 0.5;
           float pN = shFbm(wp * 1.25 + warp * 0.85);
           float microGrain = shNoise(vGWorld.xz * 5.8);

           float edgeFade = uIsSidewalk > 0.5 ? 1.0 : smoothstep(0.0, 0.22, vRoadEdge);
           float gutterAO = uIsSidewalk > 0.5 ? 1.0 : mix(0.62, 1.0, smoothstep(0.0, 0.18, vRoadEdge));
           float crownBias = uIsSidewalk > 0.5 ? 0.08 : (smoothstep(0.55, 1.0, vRoadEdge) * 0.09);

           float thresh = (uIsSidewalk > 0.5 ? 0.34 : 0.44) - crownBias;
           float gPuddle = smoothstep(thresh + 0.07, thresh - 0.06, pN) * uWetness * edgeFade;
           float gDamp = smoothstep(thresh + 0.28, thresh - 0.04, pN) * uWetness;

           diffuseColor.rgb *= gutterAO;
           diffuseColor.rgb *= mix(1.0, 0.54, gPuddle * 0.85 + gDamp * 0.42);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float dampRough = mix(roughness, 0.38 + microGrain * 0.16, gDamp);
           float roughnessFactor = mix(dampRough, 0.055, gPuddle);`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           if (uReflOn > 0.5 && uWetness > 0.05 && (gPuddle > 0.01 || gDamp > 0.05)) {
             vec4 rProj = uReflMatrix * vec4(vGWorld, 1.0);
             vec2 rUv = rProj.xy / max(rProj.w, 0.0001);

             // Concentric raindrop ripples + subtle breeze shimmer inside puddles
             vec2 dropRip = rainRippleGrad(vGWorld.xz, uTime) * 0.0065 * gPuddle;
             vec2 breezeRip = vec2(
               sin(vGWorld.x * 2.4 + uTime * 1.4) * 0.0012,
               cos(vGWorld.z * 2.2 - uTime * 1.1) * 0.0012
             ) * gPuddle;
             vec2 grainJitter = (vec2(microGrain, shNoise(vGWorld.xz * 6.3 + 4.0)) - 0.5) * 0.014 * (1.0 - gPuddle);

             float blurR = mix(0.0022, 0.024, clamp((roughnessFactor - 0.05) * 1.8, 0.0, 1.0));
             vec2 cUv = clamp(rUv + dropRip + breezeRip + grainJitter, vec2(0.004), vec2(0.996));
             vec3 reflCol = texture2D(uRefl, cUv).rgb * 0.36;
             reflCol += texture2D(uRefl, clamp(cUv + vec2( blurR,  blurR * 0.6), vec2(0.004), vec2(0.996))).rgb * 0.16;
             reflCol += texture2D(uRefl, clamp(cUv + vec2(-blurR,  blurR * 0.6), vec2(0.004), vec2(0.996))).rgb * 0.16;
             reflCol += texture2D(uRefl, clamp(cUv + vec2( blurR * 0.6, -blurR), vec2(0.004), vec2(0.996))).rgb * 0.16;
             reflCol += texture2D(uRefl, clamp(cUv + vec2(-blurR * 0.6, -blurR), vec2(0.004), vec2(0.996))).rgb * 0.16;

             vec3 vDir = normalize(cameraPosition - vGWorld);
             float fresnel = 0.08 + 0.92 * pow(1.0 - max(vDir.y, 0.0), 3.6);
             float puddleRefl = gPuddle * 0.86;
             float dampRefl = gDamp * (1.0 - gPuddle) * (uIsSidewalk > 0.5 ? 0.16 : 0.24);
             float reflMix = clamp((puddleRefl + dampRefl) * fresnel, 0.0, 0.88);
             reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, reflCol, reflMix);
           }

           vec3 vDir2 = normalize(cameraPosition - vGWorld);
           vec3 halfV = normalize(normalize(uSunDirW) + vDir2);
           float sunGlint = pow(max(halfV.y, 0.0), mix(14.0, 80.0, gPuddle));
           reflectedLight.directSpecular += uSunColW * sunGlint * (gDamp * 0.14 + gPuddle * 0.55) * uWetness;`
        );
  };
  mat.customProgramCacheKey = () => `shimokita-wet-v4-${keySuffix}`;
  return mat;
}

/* ---------- Inject Realistic Post-Rain Damp Asphalt + Subtle Scattered Puddles onto Artist GLB Road ---------- */
export function injectWetReflectionOnArtistRoad(mat, roadUniforms) {
  mat.envMapIntensity = 0.72;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, roadUniforms);

    shader.vertexShader =
      `varying vec3 vWetWPos;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vWetWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader =
      `uniform float uTime;
       uniform float uWetness;
       uniform float uReflOn;
       uniform sampler2D uRefl;
       uniform mat4 uReflMatrix;
       uniform vec3 uSunDirW;
       uniform vec3 uSunColW;
       varying vec3 vWetWPos;

       float arHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
       vec2 arHash2(vec2 p) { return vec2(arHash(p), arHash(p + vec2(37.2, 17.9))); }
       float arNoise(vec2 p) {
         vec2 i = floor(p), f = fract(p);
         f = f * f * (3.0 - 2.0 * f);
         return mix(
           mix(arHash(i), arHash(i + vec2(1.0, 0.0)), f.x),
           mix(arHash(i + vec2(0.0, 1.0)), arHash(i + vec2(1.0, 1.0)), f.x),
           f.y
         );
       }
       float arFbm(vec2 p) {
         return arNoise(p) * 0.52 + arNoise(p * 2.15 + 3.1) * 0.28 + arNoise(p * 4.3 + 7.4) * 0.14 + arNoise(p * 8.7 + 1.2) * 0.06;
       }
       vec2 arRainRipple(vec2 wp, float t) {
         vec2 g = vec2(0.0);
         for (int layer = 0; layer < 2; layer++) {
           vec2 p = wp * (layer == 0 ? 1.15 : 1.9) + vec2(float(layer) * 11.7);
           vec2 id = floor(p);
           vec2 f = fract(p) - 0.5;
           vec2 rnd = arHash2(id);
           float age = fract(t * (0.26 + rnd.x * 0.20) + rnd.y);
           float isOn = step(0.62, arHash(id + floor(t * 0.26 + rnd.y)));
           vec2 d = f - (rnd - 0.5) * 0.52;
           float dist = length(d);
           float ringR = age * 0.42;
           float ring = sin((dist - ringR) * 40.0) * exp(-abs(dist - ringR) * 18.0) * (1.0 - age) * isOn;
           g += normalize(d + vec2(1e-4)) * ring;
         }
         return g;
       }\n` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           // Realistic post-rain alley: ~85% matte/damp dark grainy asphalt, only ~15% shallow scattered puddles!
           vec2 wp = vWetWPos.xz * 0.34;
           vec2 warp = vec2(arFbm(wp + vec2(1.7, 9.2)), arFbm(wp + vec2(8.3, 2.8))) - 0.5;
           float pN = arFbm(wp * 1.45 + warp * 0.85);
           float microG = arNoise(vWetWPos.xz * 18.0);

           // Tight puddle mask (~15% coverage, small organic low-lying patches — NOT a flooded river!)
           float aPuddle = smoothstep(0.37, 0.27, pN) * uWetness;
           float aDamp = smoothstep(0.56, 0.35, pN) * uWetness;

           // Realistic Tokyo asphalt: dry matte at wetness=0, dark wet/puddle pools as wetness rises!
           diffuseColor.rgb *= mix(0.96, 0.42, aPuddle * 0.72 + aDamp * 0.35);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           // Dry/slightly damp asphalt stays realistically rough with fine porous-pavement micro-grain
           float fineAgg = arNoise(vWetWPos.xz * 48.0);
           float baseAsphaltR = max(roughnessFactor, 0.64) + (fineAgg - 0.5) * 0.14;
           float dampR = mix(baseAsphaltR, 0.36 + microG * 0.14 + (fineAgg - 0.5) * 0.10, aDamp);
           roughnessFactor = clamp(mix(dampR, 0.08 + microG * 0.04, aPuddle), 0.06, 0.95);`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           if (uReflOn > 0.5 && uWetness > 0.05 && aPuddle > 0.02) {
             vec4 rProj = uReflMatrix * vec4(vWetWPos, 1.0);
             vec2 rUv = rProj.xy / max(rProj.w, 0.0001);

             vec2 dropRip = arRainRipple(vWetWPos.xz, uTime) * 0.0038 * aPuddle;
             vec2 grainJ = (vec2(microG, arNoise(vWetWPos.xz * 19.0 + 4.0)) - 0.5) * 0.009 * (1.0 - aPuddle * 0.7);

             float blurR = mix(0.0028, 0.018, clamp((roughnessFactor - 0.08) * 2.5, 0.0, 1.0));
             vec2 cUv = clamp(rUv + dropRip + grainJ, vec2(0.004), vec2(0.996));
             vec3 reflCol = texture2D(uRefl, cUv).rgb * 0.36;
             reflCol += texture2D(uRefl, clamp(cUv + vec2( blurR,  blurR * 0.6), vec2(0.004), vec2(0.996))).rgb * 0.16;
             reflCol += texture2D(uRefl, clamp(cUv + vec2(-blurR,  blurR * 0.6), vec2(0.004), vec2(0.996))).rgb * 0.16;
             reflCol += texture2D(uRefl, clamp(cUv + vec2( blurR * 0.6, -blurR), vec2(0.004), vec2(0.996))).rgb * 0.16;
             reflCol += texture2D(uRefl, clamp(cUv + vec2(-blurR * 0.6, -blurR), vec2(0.004), vec2(0.996))).rgb * 0.16;

             // Physically plausible restrained puddle reflection (absorbed by dark asphalt beneath)
             vec3 vDir = normalize(cameraPosition - vWetWPos);
             float fresnel = 0.06 + 0.72 * pow(1.0 - max(vDir.y, 0.0), 3.4);
             float reflMix = clamp(aPuddle * fresnel * 0.68, 0.0, 0.58);
             reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, reflCol * 0.55, reflMix);
           }`
        );
  };
  mat.customProgramCacheKey = () => `shimokita-artist-wet-v7`;
  mat.needsUpdate = true;
  return mat;
}

/* ---------- Photorealistic HDRI Sky Dome (PolyHaven Evening PureSky for GLB Realistic Mode) ---------- */
export function createRealisticHDRISky(hdrTex) {
  const uniforms = {
    tHdr: { value: hdrTex },
    uExposure: { value: 0.68 },
    uYaw: { value: 1.95 },
    uTint: { value: new THREE.Color(0.68, 0.80, 1.12) },
    uHorizonTint: { value: new THREE.Color(1.18, 0.80, 0.62) },
    uOvercast: { value: 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tHdr;
      uniform float uExposure;
      uniform float uYaw;
      uniform vec3 uTint;
      uniform vec3 uHorizonTint;
      uniform float uOvercast;
      varying vec3 vWorldDir;

      const float PI = 3.14159265359;
      void main() {
        vec3 d = normalize(vWorldDir);
        float phi = atan(d.z, d.x) + uYaw;
        float u = fract(phi / (2.0 * PI) + 0.5);
        float v = clamp(asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5, 0.002, 0.998);
        vec3 col = texture2D(tHdr, vec2(u, v)).rgb;

        // Subtle photographic twilight temperature blend (cool dusk zenith + warm backlit clouds near horizon)
        float h = smoothstep(0.02, 0.34, max(d.y, 0.0));
        vec3 grade = mix(uHorizonTint, uTint, h);
        col *= grade * uExposure;

        // Overcast / rainy / foggy / snowy atmospheric diffusion
        if (uOvercast > 0.01) {
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          vec3 overcastCol = vec3(lum * 0.94, lum * 0.98, lum * 1.08);
          col = mix(col, overcastCol, clamp(uOvercast * 0.75, 0.0, 0.85));
        }

        // Darken below horizon cleanly so no bright reflection bleeds under ground apron
        col *= smoothstep(-0.08, 0.02, d.y);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(420, 48, 32), mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/* ---------- Realistic World-Space Micro-Detail Normal/Roughness + Backlit Glass/Lantern Polish ---------- */
export function injectRealisticMicroDetail(mat, hasEmissive = false) {
  const key = hasEmissive ? 'shimokita-micro-emis-v7' : 'shimokita-micro-v7';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `varying vec3 vMicroWPos;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vMicroWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader =
      `varying vec3 vMicroWPos;
       float mdHash(vec3 p) {
         p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
         p *= 17.0;
         return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
       }
       float mdNoise(vec3 x) {
         vec3 i = floor(x);
         vec3 f = fract(x);
         f = f * f * (3.0 - 2.0 * f);
         return mix(
           mix(mix(mdHash(i + vec3(0,0,0)), mdHash(i + vec3(1,0,0)), f.x),
               mix(mdHash(i + vec3(0,1,0)), mdHash(i + vec3(1,1,0)), f.x), f.y),
           mix(mix(mdHash(i + vec3(0,0,1)), mdHash(i + vec3(1,0,1)), f.x),
               mix(mdHash(i + vec3(0,1,1)), mdHash(i + vec3(1,1,1)), f.x), f.y),
           f.z
         );
       }\n` +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float mdDist = length(cameraPosition - vMicroWPos);
           float mdFade = 1.0 - smoothstep(4.0, 18.0, mdDist);
           float mdN1 = mdNoise(vMicroWPos * 14.0);
           float mdN2 = mdNoise(vMicroWPos * 34.0);
           float mdVal = mdN1 * 0.62 + mdN2 * 0.38;
           // Tactile surface breakup: eliminates flat plastic/clay roughness while keeping glossy trim crisp!
           roughnessFactor = clamp(roughnessFactor + (mdVal - 0.5) * 0.16 * mdFade, 0.06, 0.96);`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           if (mdFade > 0.02) {
             vec3 dPdx = dFdx(vMicroWPos);
             vec3 dPdy = dFdy(vMicroWPos);
             float e = 0.015;
             float mdN0 = mdNoise(vMicroWPos * 22.0);
             float nX = mdNoise((vMicroWPos + vec3(e, 0.0, 0.0)) * 22.0) - mdN0;
             float nY = mdNoise((vMicroWPos + vec3(0.0, e, 0.0)) * 22.0) - mdN0;
             float nZ = mdNoise((vMicroWPos + vec3(0.0, 0.0, e)) * 22.0) - mdN0;
             vec3 gradW = vec3(nX, nY, nZ);
             vec2 gTan = vec2(dot(gradW, dPdx), dot(gradW, dPdy));
             normal = normalize(normal + vec3(clamp(gTan * 18.0, vec2(-0.35), vec2(0.35)), 0.0) * 0.24 * mdFade);
           }`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           ${hasEmissive ? `
           float eLum = dot(totalEmissiveRadiance, vec3(0.299, 0.587, 0.114));
           if (eLum > 0.05) {
             // Natural backlit acrylic/paper lantern falloff (warmer core, richer edges) + glossy glass reflection!
             float nv = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
             float coreFalloff = 0.72 + 0.38 * pow(nv, 0.65);
             float subtleTex = 0.93 + 0.14 * mdVal;
             totalEmissiveRadiance *= coreFalloff * subtleTex;
             roughnessFactor = mix(roughnessFactor, 0.12, smoothstep(0.08, 0.35, eLum));
           }` : ''}`
        );
  };
  mat.customProgramCacheKey = () => key;
  mat.needsUpdate = true;
  return mat;
}

/* ---------- Anime Backlit Leaf Canopy Material (Supports per-instance color + GPU Wind Sway!) ---------- */
function createAnimeFoliageMaterial(leafTex, envUniforms, keySuffix) {
  const mat = new THREE.MeshStandardMaterial({
    map: leafTex,
    alphaTest: 0.40,
    side: THREE.DoubleSide,
    roughness: 0.80,
    metalness: 0.0,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, envUniforms);
    shader.vertexShader =
      `uniform float uTime;
       varying vec3 vLeafWorld;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 wpInst = modelMatrix * vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           wpInst = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
         #endif
         float sway = sin(uTime * 1.85 + wpInst.x * 0.55 + wpInst.z * 0.45) * 0.095;
         transformed.x += sway * (uv.y - 0.15);
         transformed.z += cos(uTime * 1.45 + wpInst.z * 0.6) * 0.065 * (uv.y - 0.15);`
      ).replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vLeafWorld = worldPosition.xyz;`
      );

    shader.fragmentShader =
      `uniform vec3 uSunDirW;
       uniform vec3 uSunColW;
       varying vec3 vLeafWorld;\n` +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `// Subtle translucent sunset backlight ONLY when facing sun — keeps shaded greens rich & varied!
         vec3 vToCam = normalize(cameraPosition - vLeafWorld);
         float backLit = pow(max(dot(-vToCam, normalize(uSunDirW)), 0.0), 3.0);
         gl_FragColor.rgb += gl_FragColor.rgb * uSunColW * (backLit * 0.95);
         #include <dithering_fragment>`
      );
  };
  mat.customProgramCacheKey = () => `shimokita-foliage-v5-${keySuffix}`;
  return mat;
}

/* ---------- Swaying Japanese Noren Curtain Wind Injection ---------- */
function injectNorenWind(mat, envUniforms, idx) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, envUniforms);
    shader.vertexShader =
      `uniform float uTime;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         // Top hem (uv.y = 1) pinned to rod; bottom hem (uv.y = 0) sways gently in evening breeze!
         float hang = 1.0 - uv.y;
         transformed.z += sin(uTime * 2.2 + position.x * 3.0 + ${idx.toFixed(1)}) * 0.075 * hang * hang;`
      );
  };
  mat.customProgramCacheKey = () => `shimokita-noren-v4-${idx}`;
  return mat;
}

/* ---------- Master Material Library ---------- */
export function createMaterialLibrary(mood, planarTarget, planarMatrix) {
  const bldUniforms = {
    uSunDirW: { value: mood.sunDir.clone() },
    uRimCol: { value: new THREE.Color(mood.rimColor) },
    uRimStr: { value: mood.rimStrength },
    uAOOn: { value: 1.0 },
    uInteriorOn: { value: 1.0 },
    uWinGlow: { value: mood.windowGlow },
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
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: pbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.14,
      emissive: new THREE.Color(0xffb866),
      emissiveMap: pbr.emissiveMap,
      emissiveIntensity: mood.windowGlow,
      envMapIntensity: 1.35,
    });
    injectBuildingPBR(mat, bldUniforms, cfg.cols, 4, false);
    facades[key] = mat;
    litMaterials.push(mat);
  }

  // Detailed 1F Japanese Storefront PBR with 3D Parallax Interior Mapping!
  const sfPBR = generateShopfrontPBR();
  const shopfrontMat = new THREE.MeshStandardMaterial({
    map: sfPBR.map,
    normalMap: sfPBR.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: sfPBR.roughnessMap,
    roughness: 1.0,
    metalness: 0.12,
    emissive: new THREE.Color(0xffbd6b),
    emissiveMap: sfPBR.emissiveMap,
    emissiveIntensity: mood.windowGlow * 1.35,
    envMapIntensity: 1.4,
  });
  injectBuildingPBR(shopfrontMat, bldUniforms, 2, 1, true);
  litMaterials.push(shopfrontMat);

  // Roofs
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

  // Seamless Wet Road & Sidewalk Materials
  const asphaltPBR = generateAsphaltPBR();
  const sidewalkPBR = generateSidewalkPBR();

  const roadMat = createWetSurfaceMaterial(0x7a7688, asphaltPBR, roadUniforms, { keySuffix: 'asphalt', baseRough: 0.82 });
  const shoppingRoadMat = createWetSurfaceMaterial(0x967c78, asphaltPBR, roadUniforms, { keySuffix: 'shopping', baseRough: 0.80 });
  const promenadeMat = createWetSurfaceMaterial(0xb09d8f, sidewalkPBR, roadUniforms, { keySuffix: 'promenade', isSidewalk: true, baseRough: 0.84 });
  const groundMat = createWetSurfaceMaterial(0xa49998, sidewalkPBR, roadUniforms, { keySuffix: 'sidewalk', isSidewalk: true, baseRough: 0.85 });

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xa69c9a, roughness: 0.84, metalness: 0.04 });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xb8b0ac, roughness: 0.86, metalness: 0.02 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x303240, roughness: 0.34, metalness: 0.74 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x696166, roughness: 0.78, metalness: 0.08 });
  const cableMat = new THREE.LineBasicMaterial({ color: 0x1c1321, transparent: true, opacity: 0.82 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7a543c, roughness: 0.82, metalness: 0.02 });
  const potMat = new THREE.MeshStandardMaterial({ color: 0x995843, roughness: 0.85, metalness: 0.02 });
  const mirrorGlassMat = new THREE.MeshStandardMaterial({ color: 0xdbe6ff, roughness: 0.06, metalness: 0.92, envMapIntensity: 1.8 });
  const vinylUmbrellaMat = new THREE.MeshStandardMaterial({
    color: 0xe6eef8,
    transparent: true,
    opacity: 0.52,
    roughness: 0.14,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });

  const lampBulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.0, 1.1), toneMapped: false });
  const lanternRedMat = new THREE.MeshStandardMaterial({
    color: 0xd93b2b,
    emissive: new THREE.Color(0xff5233),
    emissiveIntensity: mood.lampGlow * 1.15,
    roughness: 0.6,
  });
  const lanternWarmMat = new THREE.MeshStandardMaterial({
    color: 0xfff0cc,
    emissive: new THREE.Color(0xffc970),
    emissiveIntensity: mood.lampGlow * 1.1,
    roughness: 0.6,
  });
  litMaterials.push(lanternRedMat, lanternWarmMat);

  // Dual Backlit Anime Leaf Canopy Materials (Broadleaf + Airy Fineleaf, tinted per-instance!)
  const leafTexes = generateAnimeLeafTextures();
  const foliageBroadMat = createAnimeFoliageMaterial(leafTexes.broadleaf, roadUniforms, 'broad');
  const foliageFineMat = createAnimeFoliageMaterial(leafTexes.fineleaf, roadUniforms, 'fine');
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });

  // Striped weathered canvas awnings + swaying fabric Noren curtains!
  const awningMats = generateAwningMaterials();
  const norenMats = generateNorenMaterials().map((m, i) => injectNorenWind(m, roadUniforms, i));

  // Vending machine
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

  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: createContactShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });

  const bikeMats = [0x355c7d, 0xb84a39, 0x4b7758, 0xd4a346, 0xded9cf].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.38, metalness: 0.55 })
  );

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
    curbMat,
    darkMetalMat,
    poleMat,
    cableMat,
    woodMat,
    potMat,
    mirrorGlassMat,
    vinylUmbrellaMat,
    lampBulbMat,
    lanternRedMat,
    lanternWarmMat,
    foliageBroadMat,
    foliageFineMat,
    trunkMat,
    awningMats,
    norenMats,
    vendEmisMat,
    contactShadowMat,
    bikeMats,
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
  for (const mat of signCache.values()) mat.emissiveIntensity = intensity * 0.72;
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
