import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import {
  MOODS,
  bakeSkyEnvMap,
  createAnimeSky,
  createMaterialLibrary,
  createRealisticHDRISky,
  injectBuildingPBR,
  injectRealisticMicroDetail,
  injectWetReflectionOnArtistRoad,
  updateSignGlow,
} from './animeMaterials.js';
import { createAmbientAudio } from './ambientAudio.js';
import { buildCityScene } from './cityBuilder.js';
import { fetchLiveOSM } from './osmLoader.js';
import { createHDRPipeline, createPlanarReflector } from './postFx.js';
import { WEATHER_PRESETS, createWeatherFX, sampleTOD } from './todWeather.js';
import { createProtagonist } from './playerCharacter.js?v=17';
import { KONBINI_ITEMS, createKonbiniStore } from './konbiniStore.js?v=13';
import { createClothingStore } from './clothingStore.js?v=16';

/* =========================================================
 *  下北沢・雨后黄昏 3D (v4.1 Web 标杆 + Mac mini M4 GLB 预览桥接)
 * ========================================================= */

const $ = (id) => document.getElementById(id);
const ui = {
  canvas: $('scene'),
  title: $('district-title'),
  meta: $('district-meta'),
  btnAudio: $('btn-audio'),
  btnMode: $('btn-mode'),
  btnDrawer: $('btn-drawer'),
  btnCloseDrawer: $('btn-close-drawer'),
  drawer: $('drawer'),
  cameraBar: $('camera-bar'),
  moodBar: $('mood-bar'),
  joystick: $('joystick'),
  joyKnob: $('joy-knob'),
  chkInterior: $('chk-interior'),
  chkGodRays: $('chk-godrays'),
  chkBloom: $('chk-bloom'),
  chkWet: $('chk-wet'),
  chkAO: $('chk-ao'),
  chkCollide: $('chk-collide'),
  chkOutlines: $('chk-outlines'),
  chkPoles: $('chk-poles'),
  chkProps: $('chk-props'),
  lensBar: $('lens-bar'),
  btnExport: $('btn-export'),
  btnLoadGlb: $('btn-load-glb'),
  btnPickGlb: $('btn-pick-glb'),
  fileGlb: $('file-glb'),
  toast: $('toast'),
  rngTod: $('rng-tod'),
  todClock: $('tod-clock'),
  todPeriod: $('tod-period'),
  todBar: $('tod-bar'),
  chkTodAuto: $('chk-tod-auto'),
  weatherBar: $('weather-bar'),
  rngWeatherInt: $('rng-weather-int'),
  valWeatherInt: $('val-weather-int'),
  rngWetness: $('rng-wetness'),
  valWetness: $('val-wetness'),
  genderBar: $('gender-bar'),
  viewBar: $('view-bar'),
  drawerWallet: $('drawer-wallet'),
  btnGotoKonbini: $('btn-goto-konbini'),
  interactPrompt: $('interact-prompt'),
  promptLabel: $('interact-label'),
  dressUI: $('dress-ui'),
  dressSheet: $('dress-sheet'),
  dressTabs: $('dress-tabs'),
  dressOptions: $('dress-options'),
  dressGender: $('dress-gender'),
  btnDressExit: $('btn-dress-exit'),
  btnDressAuto: $('btn-dress-auto'),
  btnDressFold: $('btn-dress-fold'),
  fade: $('fade'),
  shopModal: $('shop-modal'),
  shopWallet: $('shop-wallet'),
  btnCloseShop: $('btn-close-shop'),
  clerkDialogue: $('clerk-dialogue'),
  shopGrid: $('shop-grid'),
  invChips: $('inv-chips'),
  btnUnequip: $('btn-unequip'),
};

/* ---------- Renderer ---------- */
const isMobileDevice = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
const MAX_DPR = isMobileDevice ? 1.5 : 2.0;
const renderer = new THREE.WebGLRenderer({ canvas: ui.canvas, antialias: !isMobileDevice, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_DPR));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping; // Handled by AgX pass in postFx.js
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, 1, 0.3, 600);

/* ---------- OrbitControls ---------- */
const controls = new OrbitControls(camera, ui.canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.485;
controls.minDistance = 8;
controls.maxDistance = 210;
controls.panSpeed = 0.85;

/* ---------- Post-FX & Planar Reflection ---------- */
const hdrPipeline = createHDRPipeline(renderer);
const planarReflector = createPlanarReflector(0.044);
const ambientAudio = createAmbientAudio();

/* ---------- Lighting, Sky, Weather & PMREM IBL ---------- */
let currentMoodKey = 'sunset';
let currentTodHours = 17.25;
let currentWeatherKey = 'afterrain';
let currentWeatherInt = 0.35;
let currentWetness = 0.78;
let todAutoPlay = false;
let lastIblBakeMs = 0;
let currentMood = sampleTOD(currentTodHours);

const sky = createAnimeSky(currentMood);
scene.add(sky.mesh);

const gltfLoader = new GLTFLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/');
gltfLoader.setDRACOLoader(dracoLoader);

const weatherFX = createWeatherFX(scene);
const protagonist = createProtagonist('female', gltfLoader);
protagonist.root.position.set(0, 0.052, 5.4);
scene.add(protagonist.root);

let konbiniStore = null;
let camView = 'third'; // 'third' (default third-person) | 'first'
let shopOpen = false;
let nearClerkFlag = false;
let insideKonbiniFlag = false;
let boutiqueStore = null;
let insideBoutiqueFlag = false;
let nearBoothFlag = false;
let promptMode = null; // 'clerk' | 'fitting' | null
const dress = { active: false, tween: null, saved: null, auto: false, tab: 'looks' };
let walletYen = 2500;
const playerInventory = []; // [{ item, qty }]

function mountKonbini(pos, rotY) {
  if (konbiniStore) {
    scene.remove(konbiniStore.root);
    konbiniStore = null;
  }
  konbiniStore = createKonbiniStore({
    position: pos,
    rotationY: rotY,
    gltfLoader,
    onDoorOpen: () => {
      ambientAudio.playKonbiniChime();
      if (!shopOpen) showToast('🔔 いらっしゃいませ！（便利店自动门已开启）', 2200);
    },
  });
  scene.add(konbiniStore.root);
}

function mountBoutique(pos, rotY) {
  if (boutiqueStore) {
    scene.remove(boutiqueStore.root);
    boutiqueStore = null;
  }
  boutiqueStore = createClothingStore({
    position: pos,
    rotationY: rotY,
    gltfLoader,
    onDoorOpen: () => {
      ambientAudio.playKonbiniChime();
      showToast('👗 いらっしゃいませ！FURUGI 古着店 · 走近试衣间可换装', 2600);
    },
  });
  scene.add(boutiqueStore.root);
}

const hemiLight = new THREE.HemisphereLight(currentMood.hemiSky, currentMood.hemiGround, currentMood.hemiIntensity);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(currentMood.sunColor, currentMood.sunIntensity);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
Object.assign(sunLight.shadow.camera, { left: -135, right: 135, top: 135, bottom: -135, near: 10, far: 360 });
sunLight.shadow.bias = -0.0006;
sunLight.shadow.normalBias = 0.035;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(currentMood.fillColor, currentMood.fillIntensity);
fillLight.position.set(80, 60, 90);
scene.add(fillLight);

scene.fog = new THREE.FogExp2(currentMood.fogColor, currentMood.fogDensity);

const libs = createMaterialLibrary(currentMood, planarReflector.target, planarReflector.reflMatrix);
let envRT = null;
let realisticSky = null;
let realisticHdrTex = null;

function rebuildEnvMap() {
  if (envRT) envRT.dispose();
  const activeSkyMesh = (customGlbRoot && realisticSky) ? realisticSky.mesh : sky.mesh;
  envRT = bakeSkyEnvMap(renderer, activeSkyMesh);
  scene.environment = envRT.texture;
}

/* ---------- Camera Presets ---------- */
const CAM_PRESETS = {
  overview: {
    pos: new THREE.Vector3(78, 44, 84),
    target: new THREE.Vector3(-8, 6, -4),
    fov: 46,
    walk: false,
  },
  shotengai: {
    pos: new THREE.Vector3(-56, 1.95, 64),
    target: new THREE.Vector3(-12, 5.2, 14),
    fov: 55,
    walk: true,
  },
  viaduct: {
    pos: new THREE.Vector3(12, 2.05, 18),
    target: new THREE.Vector3(-38, 8.8, -5),
    fov: 54,
    walk: true,
  },
  alley: {
    pos: new THREE.Vector3(19.2, 1.8, 42),
    target: new THREE.Vector3(19.6, 4.2, -22),
    fov: 56,
    walk: true,
  },
};

const GLB_CAM_PRESETS = {
  overview: {
    pos: new THREE.Vector3(8.5, 11.5, 14.5),
    target: new THREE.Vector3(0.0, 2.6, -1.5),
    fov: 48,
    walk: false,
  },
  shotengai: {
    pos: new THREE.Vector3(0.0, 0.052, 5.4),
    target: new THREE.Vector3(-0.15, 1.85, -6.0),
    fov: 54,
    walk: true,
  },
  viaduct: {
    pos: new THREE.Vector3(-0.15, 0.052, -2.2),
    target: new THREE.Vector3(0.35, 1.65, 7.5),
    fov: 54,
    walk: true,
  },
  alley: {
    pos: new THREE.Vector3(-0.22, 0.052, 2.0),
    target: new THREE.Vector3(0.05, 1.95, -8.0),
    fov: 54,
    walk: true,
  },
};

/* ---------- State ---------- */
let city = null;
let activeData = null;
let builtinCache = null;
let navMode = 'orbit';
let camTween = null;

const walkState = {
  yaw: 0, pitch: 0,
  keys: new Set(),
  joyX: 0, joyY: 0,
  lookPointer: null, lastX: 0, lastY: 0,
};

function showToast(msg, duration = 2600) {
  ui.toast.textContent = msg;
  ui.toast.classList.remove('hidden');
  clearTimeout(showToast._t);
  if (duration > 0) showToast._t = setTimeout(() => ui.toast.classList.add('hidden'), duration);
}

const MOOD_TO_HOURS = { sunset: 17.25, magic: 17.833, bluehour: 18.417 };
const _fogCol = new THREE.Color();
const _overcastFog = new THREE.Color();

function updateMetaBadge() {
  const wp = WEATHER_PRESETS[currentWeatherKey];
  if (city) {
    ui.meta.textContent = `${city.stats.core} 栋建筑 · ${currentMood.label} · ${wp.label}`;
  } else if (customGlbRoot) {
    ui.meta.textContent = customGlbGiMats.length > 0
      ? `2K PBR · M4 GI · ${currentMood.label} · ${wp.label}`
      : `写实 3D 实景 · ${currentMood.label} · ${wp.label}`;
  }
}

/* ---------- Unified Real-Time TOD + Weather Application ---------- */
function applyEnvironment({ rebuildIBL = true } = {}) {
  const tod = sampleTOD(currentTodHours);
  const wp = WEATHER_PRESETS[currentWeatherKey] || WEATHER_PRESETS.afterrain;
  const wInt = currentWeatherInt;
  const skyDim = THREE.MathUtils.lerp(1.0, wp.skyDim, wInt);
  const sunDim = THREE.MathUtils.lerp(1.0, wp.sunDim, wInt);
  const fogAdd = wp.fogBoost * wInt;
  const overcast = (currentWeatherKey === 'rain' || currentWeatherKey === 'fog' || currentWeatherKey === 'snow') ? wInt : 0.0;

  currentMood = {
    ...tod,
    bloomStrength: tod.bloomStrength + wp.bloomBoost * wInt,
    godRayStrength: tod.godRayStrength * Math.max(0.0, 1.0 - overcast * 0.85),
    exposure: tod.exposure * THREE.MathUtils.lerp(1.0, 0.92, overcast * 0.5),
  };

  const isGlb = Boolean(customGlbRoot);
  const hasGI = isGlb && customGlbGiMats.length > 0;
  // Smooth daytime factor (0 at dusk/night, 1 at bright daytime 08:30-15:30)
  const dayFactor = THREE.MathUtils.smoothstep(tod.sunElDeg, 8.0, 32.0);

  sunLight.position.copy(tod.sunDir).multiplyScalar(isGlb ? 48 : 170);
  sunLight.color.setHex(tod.sunColor);
  if (isGlb && hasGI) {
    // At daytime, bring real sun shadows + clean skylight forward; at dusk/night, let Cycles M4 GI lead!
    const glbSunRatio = THREE.MathUtils.lerp(0.22, 0.78, dayFactor);
    sunLight.intensity = tod.sunIntensity * glbSunRatio * sunDim;
    hemiLight.color.setHex(tod.hemiSky);
    hemiLight.groundColor.setHex(tod.hemiGround);
    hemiLight.intensity = THREE.MathUtils.lerp(0.05, 0.58, dayFactor) * skyDim + overcast * 0.14;
    fillLight.color.setHex(tod.fillColor);
    fillLight.intensity = THREE.MathUtils.lerp(0.0, 0.28, dayFactor) * skyDim;
  } else {
    sunLight.intensity = (isGlb ? tod.sunIntensity * 0.78 : tod.sunIntensity) * sunDim;
    hemiLight.color.setHex(isGlb ? 0x5c7399 : tod.hemiSky);
    hemiLight.groundColor.setHex(isGlb ? 0x10131c : tod.hemiGround);
    hemiLight.intensity = (isGlb ? 0.22 : tod.hemiIntensity) * skyDim;
    fillLight.color.setHex(tod.fillColor);
    fillLight.intensity = (isGlb ? 0.12 : tod.fillIntensity) * skyDim;
  }

  if (hasGI) {
    const giInt = tod.giScale * Math.PI * THREE.MathUtils.lerp(1.0, 0.76, overcast * 0.7);
    for (const gm of customGlbGiMats) gm.lightMapIntensity = giInt;
  }
  for (const item of customGlbEmisMats) {
    // Emissive shop signs & lanterns dim in bright midday sun and glow richly from dusk through night!
    item.mat.emissiveIntensity = item.base * tod.emisScale * (1.0 + overcast * 0.22);
  }
  for (const pl of customGlbPointLights) {
    pl.light.intensity = pl.base * tod.pointScale;
  }

  // Sync realistic PolyHaven HDRI sky dome & atmospheric fog
  if (isGlb && realisticSky) {
    realisticSky.uniforms.uExposure.value = tod.hdrExp * skyDim;
    realisticSky.uniforms.uTint.value.setRGB(...tod.hdrTint);
    realisticSky.uniforms.uHorizonTint.value.setRGB(...tod.hdrHoriz);
    realisticSky.uniforms.uOvercast.value = overcast;
    // Gently shift cloud azimuth as the sun moves across the day
    realisticSky.uniforms.uYaw.value = 1.95 + THREE.MathUtils.degToRad(tod.sunAzDeg - 264) * 0.45;

    _fogCol.setHex(tod.fogColor);
    if (currentWeatherKey === 'fog' || currentWeatherKey === 'snow' || currentWeatherKey === 'rain') {
      const fogLum = THREE.MathUtils.lerp(0.14, 0.78, dayFactor);
      _overcastFog.setRGB(
        fogLum * (currentWeatherKey === 'snow' ? 0.96 : 0.88),
        fogLum * (currentWeatherKey === 'snow' ? 0.99 : 0.92),
        fogLum * (currentWeatherKey === 'snow' ? 1.06 : 1.02),
      );
      _fogCol.lerp(_overcastFog, Math.min(0.85, wInt * 0.9));
    } else if (dayFactor < 0.25) {
      _fogCol.multiplyScalar(0.32);
    }
    scene.fog.color.copy(_fogCol);
    scene.fog.density = 0.0010 + fogAdd * (currentWeatherKey === 'fog' ? 1.85 : 1.15);
    libs.skylineMat.color.setHex(tod.skylineColor);
  } else {
    _fogCol.setHex(tod.fogColor);
    if (overcast > 0.05) {
      const fogLum = THREE.MathUtils.lerp(0.18, 0.80, dayFactor);
      _overcastFog.setRGB(fogLum * 0.90, fogLum * 0.94, fogLum * 1.04);
      _fogCol.lerp(_overcastFog, overcast * 0.75);
    }
    scene.fog.color.copy(_fogCol);
    scene.fog.density = (isGlb ? 0.0012 : tod.fogDensity) + fogAdd;
    libs.skylineMat.color.setHex(tod.skylineColor);
  }

  sky.uniforms.uTop.value.setHex(tod.skyTop);
  sky.uniforms.uMid.value.setHex(tod.skyMid);
  sky.uniforms.uHorizon.value.setHex(tod.skyHorizon);
  sky.uniforms.uCloudDark.value.setHex(tod.cloudDark);
  sky.uniforms.uCloudLit.value.setHex(tod.cloudLit);
  sky.uniforms.uSunDir.value.copy(tod.sunDir);

  libs.bldUniforms.uSunDirW.value.copy(tod.sunDir);
  libs.bldUniforms.uRimCol.value.setHex(tod.rimColor);
  libs.bldUniforms.uRimStr.value = ui.chkAO.checked ? tod.rimStrength * sunDim : 0.0;
  libs.bldUniforms.uWinGlow.value = tod.windowGlow;
  libs.roadUniforms.uSunDirW.value.copy(tod.sunDir);
  libs.roadUniforms.uSunColW.value.setHex(tod.sunColor);
  libs.roadUniforms.uWetness.value = ui.chkWet.checked ? currentWetness : 0.0;

  libs.outlineMat.color.setHex(0x20152a);

  for (const mat of libs.litMaterials) {
    mat.emissiveIntensity =
      mat === libs.shopfrontMat
        ? tod.windowGlow * 1.45
        : (mat === libs.vendEmisMat || mat === libs.lanternRedMat || mat === libs.lanternWarmMat)
          ? tod.lampGlow * 1.1
          : tod.windowGlow;
  }
  updateSignGlow(tod.lampGlow);

  if (city) {
    for (const sp of city.lampSprites) sp.material.opacity = Math.min(0.85, tod.lampGlow * 0.4);
    for (const pl of city.streetLights) pl.intensity = 10 + tod.lampGlow * 16;
    city.dustMat.opacity = currentWeatherKey === 'clear' || currentWeatherKey === 'afterrain' ? 0.35 : 0.12;
  }

  weatherFX.setWeather(currentWeatherKey, currentWeatherInt);
  ambientAudio.setRainLevel(currentWeatherKey === 'rain' ? currentWeatherInt : 0.0);

  // Throttled PMREM rebuild so dragging the 24h TOD slider stays butter-smooth at 60fps
  const nowMs = performance.now();
  if (rebuildIBL || nowMs - lastIblBakeMs > 160) {
    rebuildEnvMap();
    lastIblBakeMs = nowMs;
  }

  // Sync UI controls & clock readouts
  ui.todClock.textContent = tod.clock;
  ui.todPeriod.textContent = tod.label.split(' ')[0];
  if (document.activeElement !== ui.rngTod) ui.rngTod.value = currentTodHours.toFixed(2);

  for (const btn of ui.moodBar.querySelectorAll('.mood-btn')) {
    const targetH = MOOD_TO_HOURS[btn.dataset.mood];
    btn.classList.toggle('active', Math.abs(currentTodHours - targetH) < 0.18);
  }
  for (const btn of ui.todBar.querySelectorAll('[data-tod]')) {
    const th = parseFloat(btn.dataset.tod);
    btn.classList.toggle('active', Math.abs(currentTodHours - th) < 0.25);
  }
  for (const btn of ui.weatherBar.querySelectorAll('[data-weather]')) {
    btn.classList.toggle('active', btn.dataset.weather === currentWeatherKey);
  }
  updateMetaBadge();
}

function applyMood(key) {
  currentMoodKey = key;
  if (MOOD_TO_HOURS[key] !== undefined) currentTodHours = MOOD_TO_HOURS[key];
  applyEnvironment({ rebuildIBL: true });
}

function setWeatherPreset(key) {
  const wp = WEATHER_PRESETS[key];
  if (!wp) return;
  currentWeatherKey = key;
  currentWeatherInt = wp.defaultIntensity;
  currentWetness = wp.defaultWet;
  ui.rngWeatherInt.value = String(Math.round(currentWeatherInt * 100));
  ui.valWeatherInt.textContent = `${Math.round(currentWeatherInt * 100)}%`;
  ui.rngWetness.value = String(Math.round(currentWetness * 100));
  ui.valWetness.textContent = `${Math.round(currentWetness * 100)}%`;
  ui.chkWet.checked = currentWetness > 0.02;
  applyEnvironment({ rebuildIBL: true });
}

/* ---------- Load & Build City ---------- */
function mountDistrict(data) {
  if (customGlbRoot) {
    scene.remove(customGlbRoot);
    customGlbRoot.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    customGlbRoot = null;
  }
  if (realisticSky) {
    scene.remove(realisticSky.mesh);
    realisticSky.mesh.geometry.dispose();
    realisticSky.mesh.material.dispose();
    realisticSky = null;
  }
  sky.mesh.visible = true;
  customGlbWetMeshes = [];
  customGlbGiMats = [];
  customGlbEmisMats = [];
  customGlbPointLights = [];
  customGlbOutlines = null;
  // Restore wide 270m shadow frustum for pure Web city
  Object.assign(sunLight.shadow.camera, { left: -135, right: 135, top: 135, bottom: -135, near: 10, far: 360 });
  sunLight.shadow.camera.updateProjectionMatrix();
  if (city) {
    scene.remove(city.root);
    city.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }
  activeData = data;
  city = buildCityScene(data, libs, currentMood);
  city.outlinesGroup.visible = ui.chkOutlines.checked;
  city.polesGroup.visible = ui.chkPoles.checked;
  city.propsGroup.visible = ui.chkProps.checked;
  scene.add(city.root);

  // Place enterable Japanese Konbini right on the Shotengai corner for pure-Web city too!
  mountKonbini(new THREE.Vector3(-47.5, 0.02, 54.0), Math.PI * 0.5);

  ui.title.textContent = (data.meta?.name || '東京街区').replace(/\s*\([^)]*\)/, '');
  ui.meta.textContent = `${city.stats.core} 栋建筑 · ${currentMood.label}`;
  applyMood(currentMoodKey);
}

async function loadBuiltin() {
  if (!builtinCache) {
    const resp = await fetch('./data/shimokitazawa.json');
    builtinCache = await resp.json();
  }
  mountDistrict(builtinCache);
}

/* ---------- Navigation ---------- */
function syncWalkAnglesFromCamera() {
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  walkState.yaw = Math.atan2(-dir.x, -dir.z);
  walkState.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.85, 0.85));
}

function getGroundY() {
  return customGlbRoot ? 0.052 : 0.02;
}

function snapCameraToProtagonist(instant = true) {
  const p = protagonist.root.position;
  const fwdX = -Math.sin(walkState.yaw);
  const fwdZ = -Math.cos(walkState.yaw);
  const rightX = Math.cos(walkState.yaw);
  const rightZ = -Math.sin(walkState.yaw);

  if (camView === 'first') {
    const eyeH = protagonist.getGender() === 'female' ? 1.52 : 1.64;
    camera.position.set(p.x, p.y + eyeH, p.z);
    return;
  }

  // Third-person over-the-shoulder follow camera (auto pulls in cleanly inside Konbini or narrow alley!)
  const inAlley = Boolean(customGlbRoot) && p.z < 8.15;
  const dist = (insideKonbiniFlag || insideBoutiqueFlag) ? 1.72 : (inAlley ? 2.05 : (customGlbRoot ? 2.45 : 3.5));
  const shoulder = (insideKonbiniFlag || insideBoutiqueFlag) ? 0.12 : (inAlley ? 0.14 : 0.26);
  const cosP = Math.cos(walkState.pitch);
  const sinP = Math.sin(walkState.pitch);

  const desired = new THREE.Vector3(
    p.x - fwdX * dist * cosP + rightX * shoulder,
    THREE.MathUtils.clamp(p.y + 1.50 - sinP * dist, p.y + 0.55, (insideKonbiniFlag || insideBoutiqueFlag) ? p.y + 2.85 : p.y + 5.5),
    p.z - fwdZ * dist * cosP + rightZ * shoulder,
  );

  // Keep camera strictly inside Konbini walls while shopping so walls never occlude the player!
  if (insideKonbiniFlag && konbiniStore) {
    const inv = konbiniStore.root.matrixWorld.clone().invert();
    const loc = desired.clone().applyMatrix4(inv);
    loc.x = THREE.MathUtils.clamp(loc.x, -2.42, 2.42);
    loc.z = THREE.MathUtils.clamp(loc.z, -2.35, 2.45);
    loc.y = THREE.MathUtils.clamp(loc.y, 0.72, 2.92);
    desired.copy(loc).applyMatrix4(konbiniStore.root.matrixWorld);
  } else if (insideBoutiqueFlag && boutiqueStore) {
    const inv = boutiqueStore.root.matrixWorld.clone().invert();
    const loc = desired.clone().applyMatrix4(inv);
    loc.x = THREE.MathUtils.clamp(loc.x, -3.2, 3.2);
    loc.z = THREE.MathUtils.clamp(loc.z, -2.8, 2.9);
    loc.y = THREE.MathUtils.clamp(loc.y, 0.72, 2.8);
    desired.copy(loc).applyMatrix4(boutiqueStore.root.matrixWorld);
  } else if (inAlley) {
    desired.x = THREE.MathUtils.clamp(desired.x, -0.92, 0.92);
  }

  if (instant) camera.position.copy(desired);
  else camera.position.lerp(desired, 0.22);

  camera.lookAt(
    p.x + fwdX * 4.2 + rightX * shoulder * 0.45,
    p.y + 1.44 + sinP * 3.2,
    p.z + fwdZ * 4.2 + rightZ * shoulder * 0.45,
  );
}

function setNavMode(mode, keepPos = true) {
  navMode = mode;
  controls.enabled = mode === 'orbit';
  ui.joystick.classList.toggle('hidden', mode !== 'walk');
  ui.btnMode.textContent = mode === 'walk' ? '切回环绕' : '街头漫游';
  protagonist.root.visible = mode === 'walk' && camView === 'third';

  if (mode === 'walk') {
    if (!keepPos) {
      const gy = getGroundY();
      if (customGlbRoot) {
        protagonist.root.position.set(0.0, gy, 5.4);
        walkState.yaw = 0;
        walkState.pitch = -0.04;
        protagonist.setFacingYaw(Math.PI);
      } else {
        protagonist.root.position.set(-56, gy, 64);
        walkState.yaw = -0.68;
        walkState.pitch = 0.02;
        protagonist.setFacingYaw(Math.atan2(Math.sin(0.68), -Math.cos(0.68)));
      }
    }
    snapCameraToProtagonist(true);
  } else {
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    controls.target.copy(camera.position).addScaledVector(fwd, customGlbRoot ? 8 : 24);
    controls.target.y = Math.max(1.5, controls.target.y);
  }
}

function goToPreset(name, instant = false) {
  for (const btn of ui.cameraBar.querySelectorAll('.dock-btn')) {
    btn.classList.toggle('active', btn.dataset.cam === name);
  }

  // Dedicated enterable Konbini entrance preset!
  if (name === 'konbini' && konbiniStore) {
    camTween = null;
    const { pos, look } = konbiniStore.getEntrancePose();
    protagonist.root.position.set(pos.x, getGroundY(), pos.z);
    const dx = look.x - pos.x;
    const dz = look.z - pos.z;
    walkState.yaw = Math.atan2(-dx, -dz);
    walkState.pitch = -0.05;
    protagonist.setFacingYaw(Math.atan2(dx, dz));
    camera.fov = 54;
    camera.updateProjectionMatrix();
    insideKonbiniFlag = false;
    setNavMode('walk', true);
    snapCameraToProtagonist(true);
    showToast('🏪 走到玻璃门前自动开门，靠近柜台可与店员购物', 3000);
    return;
  }

  if (name === 'boutique' && boutiqueStore) {
    camTween = null;
    const { pos, look } = boutiqueStore.getEntrancePose();
    protagonist.root.position.set(pos.x, getGroundY(), pos.z);
    const dx = look.x - pos.x;
    const dz = look.z - pos.z;
    walkState.yaw = Math.atan2(-dx, -dz);
    walkState.pitch = -0.05;
    protagonist.setFacingYaw(Math.atan2(dx, dz));
    camera.fov = 54;
    camera.updateProjectionMatrix();
    insideKonbiniFlag = false;
    insideBoutiqueFlag = false;
    setNavMode('walk', true);
    snapCameraToProtagonist(true);
    showToast('👗 走进 FURUGI 古着店，靠近试衣间可进入换装模式', 3200);
    return;
  }

  const presets = customGlbRoot ? GLB_CAM_PRESETS : CAM_PRESETS;
  const p = presets[name];
  if (!p) return;

  if (p.walk) {
    camTween = null;
    protagonist.root.position.set(p.pos.x, getGroundY(), p.pos.z);
    const dx = p.target.x - p.pos.x;
    const dz = p.target.z - p.pos.z;
    walkState.yaw = Math.atan2(-dx, -dz);
    walkState.pitch = -0.04;
    protagonist.setFacingYaw(Math.atan2(dx, dz));
    camera.fov = p.fov;
    camera.updateProjectionMatrix();
    insideKonbiniFlag = false;
    setNavMode('walk', true);
    snapCameraToProtagonist(true);
    return;
  }

  if (instant) {
    camera.fov = p.fov;
    camera.updateProjectionMatrix();
    camera.position.copy(p.pos);
    controls.target.copy(p.target);
    camera.lookAt(p.target);
    setNavMode('orbit', true);
    return;
  }

  const startPos = camera.position.clone();
  const startTarget = navMode === 'orbit'
    ? controls.target.clone()
    : camera.position.clone().addScaledVector(camera.getWorldDirection(new THREE.Vector3()), 12);

  camTween = {
    startTime: performance.now(),
    dur: 680,
    startPos,
    endPos: p.pos.clone(),
    startTarget,
    endTarget: p.target.clone(),
    startFov: camera.fov,
    endFov: p.fov,
    endWalk: false,
  };
}

/* ---------- Walk Input ---------- */
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'e' && !shopOpen && navMode === 'walk' && !dress.active) {
    if (promptMode === 'fitting') { enterDressMode(); return; }
    if (promptMode === 'clerk') { openShopModal(); return; }
  }
  if (k === 'escape' && dress.active) {
    exitDressMode();
    return;
  }
  if (k === 'escape' && shopOpen) {
    closeShopModal();
    return;
  }
  if (shopOpen) return;
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) walkState.keys.add(k);
});
window.addEventListener('keyup', (e) => walkState.keys.delete(e.key.toLowerCase()));

ui.canvas.addEventListener('pointerdown', (e) => {
  if (navMode !== 'walk') return;
  walkState.lookPointer = e.pointerId;
  walkState.lastX = e.clientX;
  walkState.lastY = e.clientY;
});
window.addEventListener('pointermove', (e) => {
  if (navMode !== 'walk' || e.pointerId !== walkState.lookPointer) return;
  const dx = e.clientX - walkState.lastX;
  const dy = e.clientY - walkState.lastY;
  walkState.lastX = e.clientX;
  walkState.lastY = e.clientY;
  walkState.yaw -= dx * 0.0042;
  walkState.pitch = THREE.MathUtils.clamp(walkState.pitch - dy * 0.0032, -0.55, 0.72);
});
window.addEventListener('pointerup', (e) => {
  if (e.pointerId === walkState.lookPointer) walkState.lookPointer = null;
});

const joyBase = ui.joystick.querySelector('.joy-base');
let joyPointer = null;
let joyCenter = { x: 0, y: 0 };
joyBase.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  joyPointer = e.pointerId;
  joyBase.setPointerCapture(e.pointerId);
  const r = joyBase.getBoundingClientRect();
  joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
joyBase.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyPointer) return;
  e.stopPropagation();
  const maxR = 34;
  let dx = e.clientX - joyCenter.x, dy = e.clientY - joyCenter.y;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
  ui.joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  walkState.joyX = dx / maxR;
  walkState.joyY = -dy / maxR;
});
function resetJoy(e) {
  if (e.pointerId !== joyPointer) return;
  joyPointer = null;
  walkState.joyX = walkState.joyY = 0;
  ui.joyKnob.style.transform = 'translate(0px, 0px)';
}
joyBase.addEventListener('pointerup', resetJoy);
joyBase.addEventListener('pointercancel', resetJoy);

/* ---------- UI Events ---------- */
ui.cameraBar.addEventListener('click', (e) => {
  const btn = e.target.closest('.dock-btn');
  if (btn) goToPreset(btn.dataset.cam);
});

ui.moodBar.addEventListener('click', (e) => {
  const btn = e.target.closest('.mood-btn');
  if (btn) {
    todAutoPlay = false;
    ui.chkTodAuto.checked = false;
    applyMood(btn.dataset.mood);
  }
});

// Protagonist Gender (Male/Female) + Third/First Person Perspective + Konbini Shop UI
ui.genderBar.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-gender]');
  if (!btn) return;
  for (const b of ui.genderBar.querySelectorAll('[data-gender]')) b.classList.toggle('active', b === btn);
  protagonist.setGender(btn.dataset.gender);
  showToast(btn.dataset.gender === 'male' ? '已切换主角：东京男主' : '已切换主角：东京女主');
});

ui.viewBar.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-view]');
  if (!btn) return;
  for (const b of ui.viewBar.querySelectorAll('[data-view]')) b.classList.toggle('active', b === btn);
  camView = btn.dataset.view;
  protagonist.root.visible = navMode === 'walk' && camView === 'third';
  if (navMode === 'walk') snapCameraToProtagonist(true);
  showToast(camView === 'third' ? '已切换至第三人称视角' : '已切换至第一人称视角');
});

ui.btnGotoKonbini.addEventListener('click', () => {
  toggleDrawer(false);
  goToPreset('konbini', true);
});

function renderShopUI() {
  const fmt = `¥${walletYen.toLocaleString('en-US')}`;
  ui.shopWallet.textContent = fmt;
  ui.drawerWallet.textContent = fmt;

  ui.shopGrid.innerHTML = '';
  for (const item of KONBINI_ITEMS) {
    const card = document.createElement('div');
    card.className = 'shop-item';
    const disabled = walletYen < item.price ? 'disabled' : '';
    card.innerHTML = `
      <div class="shop-item-top">
        <span class="shop-emoji">${item.icon}</span>
        <div>
          <div class="shop-name">${item.name}</div>
          <div class="shop-jp">${item.jp}</div>
        </div>
      </div>
      <div class="shop-item-foot">
        <span class="shop-price">¥${item.price}</span>
        <button class="shop-buy" data-buy="${item.id}" ${disabled}>购买</button>
      </div>
    `;
    ui.shopGrid.appendChild(card);
  }

  ui.invChips.innerHTML = '';
  if (playerInventory.length === 0) {
    ui.invChips.innerHTML = '<span class="inv-empty">还没有购买商品</span>';
  } else {
    const eq = protagonist.getEquipped();
    for (const entry of playerInventory) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'inv-chip' + (eq === entry.item.prop ? ' equipped' : '');
      btn.dataset.equip = entry.item.prop;
      btn.textContent = `${entry.item.icon} ${entry.item.name} ×${entry.qty}`;
      ui.invChips.appendChild(btn);
    }
  }
}

function openShopModal() {
  shopOpen = true;
  walkState.keys.clear();
  walkState.joyX = walkState.joyY = 0;
  ui.interactPrompt.classList.add('hidden');
  ui.shopModal.classList.remove('hidden');
  if (konbiniStore) konbiniStore.triggerClerkBow();
  ui.clerkDialogue.textContent = '「いらっしゃいませ！欢迎光临下北沢マート，请问想买点什么？」';
  renderShopUI();
}

function closeShopModal() {
  shopOpen = false;
  ui.shopModal.classList.add('hidden');
}

ui.interactPrompt.addEventListener('click', () => {
  if (promptMode === 'fitting') enterDressMode();
  else openShopModal();
});
ui.btnCloseShop.addEventListener('click', closeShopModal);
ui.shopModal.addEventListener('click', (e) => {
  if (e.target === ui.shopModal) closeShopModal();
});
ui.btnUnequip.addEventListener('click', () => {
  protagonist.equipItem(null);
  renderShopUI();
  showToast('已收起手中物品');
});

ui.shopGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-buy]');
  if (!btn) return;
  const item = KONBINI_ITEMS.find((x) => x.id === btn.dataset.buy);
  if (!item || walletYen < item.price) return;
  walletYen -= item.price;
  const existing = playerInventory.find((x) => x.item.id === item.id);
  if (existing) existing.qty += 1;
  else playerInventory.push({ item, qty: 1 });

  ambientAudio.playRegisterBeep();
  if (konbiniStore) konbiniStore.triggerClerkBow();
  protagonist.equipItem(item.prop);
  ui.clerkDialogue.textContent = `「${item.reply}」（已购入 ${item.icon}${item.name}，已拿在手中）`;
  renderShopUI();
});

ui.invChips.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-equip]');
  if (!btn) return;
  const nextProp = protagonist.getEquipped() === btn.dataset.equip ? null : btn.dataset.equip;
  protagonist.equipItem(nextProp);
  renderShopUI();
});


/* ---------- 试衣间 · 换装模式 ---------- */
const DEFAULT_PREVIEW = {
  female: { top: 0xf4f4f2, bottom: 0x1a1b20, hose: 0x26262b, shoes: 0x1a1a1e },
  male: { top: 0x1f2b45, inner: 0xa9c4e0, bottom: 0x23252b, shoes: 0x3a3a3e },
};
const hex6 = (h) => '#' + h.toString(16).padStart(6, '0');

function withFade(fn) {
  ui.fade.classList.add('on');
  setTimeout(() => {
    fn();
    setTimeout(() => ui.fade.classList.remove('on'), 60);
  }, 280);
}

function refreshInteractPrompt() {
  let mode = null;
  if (!shopOpen && !dress.active) {
    if (nearBoothFlag) mode = 'fitting';
    else if (nearClerkFlag) mode = 'clerk';
  }
  if (mode !== promptMode) {
    promptMode = mode;
    if (mode === 'fitting') ui.promptLabel.textContent = '👗 进入试衣间 · 更换服装';
    else if (mode === 'clerk') ui.promptLabel.textContent = '💬 与便利店店员对话 · 购买商品';
  }
  ui.interactPrompt.classList.toggle('hidden', !mode);
}

function dressHeightScale() { return protagonist.getGender() === 'male' ? 1.08 : 1.0; }

function dressViewPreset(name) {
  const k = dressHeightScale();
  return {
    full: { dist: 3.8 * k, ty: 0.64 * k },
    upper: { dist: 1.4 * k, ty: 1.26 * k },
    head: { dist: 0.95 * k, ty: 1.52 * k },
    feet: { dist: 1.15 * k, ty: 0.28 * k },
  }[name];
}

function startDressTween(to) {
  const t = controls.target;
  const off = (dress.virtualCam || camera.position).clone().sub(t);
  const dist = off.length();
  const from = { az: Math.atan2(off.x, off.z), dist, ty: t.y, el: Math.asin(THREE.MathUtils.clamp(off.y / dist, -1, 1)) };
  dress.tween = { t0: performance.now(), dur: 520, from, to: { ...from, ...to } };
}

function stepDressCamera() {
  const tw = dress.tween;
  if (!tw) return;
  const k = Math.min(1, (performance.now() - tw.t0) / tw.dur);
  const e = k * k * (3 - 2 * k);
  let da = tw.to.az - tw.from.az;
  da = ((da + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  const az = tw.from.az + da * e;
  const dist = THREE.MathUtils.lerp(tw.from.dist, tw.to.dist, e);
  const el = THREE.MathUtils.clamp(THREE.MathUtils.lerp(tw.from.el, tw.to.el, e), -0.05, 0.5);
  const ty = THREE.MathUtils.lerp(tw.from.ty, tw.to.ty, e);
  const c = controls.target;
  c.y = ty;
  camera.position.set(c.x + Math.sin(az) * Math.cos(el) * dist, c.y + Math.sin(el) * dist, c.z + Math.cos(az) * Math.cos(el) * dist);
  if (k >= 1) dress.tween = null;
}

function renderDressUI() {
  const cat = protagonist.getOutfitCatalog();
  const sel = protagonist.getOutfitSelection();
  const g = protagonist.getGender();

  for (const b of ui.dressGender.querySelectorAll('[data-g]')) b.classList.toggle('active', b.dataset.g === g);

  ui.dressTabs.innerHTML = '';
  const tabs = [{ id: 'looks', name: '整套搭配' }, ...cat.slots.map((s) => ({ id: s.id, name: s.name }))];
  if (!tabs.some((t) => t.id === dress.tab)) dress.tab = 'looks';
  for (const t of tabs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dress-tab' + (t.id === dress.tab ? ' active' : '');
    b.dataset.tab = t.id;
    b.textContent = t.name;
    ui.dressTabs.appendChild(b);
  }

  ui.dressOptions.innerHTML = '';
  if (dress.tab === 'looks') {
    for (const look of cat.looks) {
      const active = cat.slots.every((s) => sel[s.id] === look.sel[s.id]);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'look-chip' + (active ? ' active' : '');
      b.dataset.look = look.id;
      const dots = cat.slots.map((s) => {
        const o = s.options.find((x) => x.id === look.sel[s.id]);
        const col = o && o.hex !== null ? o.hex : DEFAULT_PREVIEW[g][s.id];
        return `<i style="background:${hex6(col)}"></i>`;
      }).join('');
      b.innerHTML = `<span class="look-dots">${dots}</span><span>${look.name}</span>`;
      ui.dressOptions.appendChild(b);
    }
  } else {
    const slot = cat.slots.find((s) => s.id === dress.tab);
    for (const o of slot.options) {
      const col = o.hex !== null ? o.hex : DEFAULT_PREVIEW[g][slot.id];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch' + (sel[slot.id] === o.id ? ' active' : '');
      b.dataset.slot = slot.id;
      b.dataset.opt = o.id;
      b.innerHTML = `<i style="background:${hex6(col)}"></i><span>${o.name}</span>`;
      ui.dressOptions.appendChild(b);
    }
  }
}

function enterDressMode() {
  if (dress.active || !boutiqueStore || navMode !== 'walk') return;
  promptMode = null;
  ui.interactPrompt.classList.add('hidden');
  walkState.keys.clear();
  walkState.joyX = walkState.joyY = 0;
  withFade(() => {
    dress.saved = {
      fov: camera.fov,
      minD: controls.minDistance, maxD: controls.maxDistance,
      minP: controls.minPolarAngle, maxP: controls.maxPolarAngle,
      pan: controls.enablePan,
    };
    dress.active = true;
    dress.tween = null;
    dress.virtualCam = null;
    dress.auto = false;
    dress.tab = 'looks';
    boutiqueStore.enterDress();

    const stand = boutiqueStore.getBoothStandPos();
    protagonist.root.position.set(stand.x, getGroundY(), stand.z);
    const yaw = boutiqueStore.getBoothFacingYaw();
    protagonist.setFacingYaw(yaw);

    setNavMode('orbit', true);
    protagonist.root.visible = true;
    document.body.classList.add('dressing');
    ui.dressUI.classList.remove('hidden');

    controls.enablePan = false;
    controls.enableDamping = true;
    controls.minDistance = 0.8;
    controls.maxDistance = 4.6;
    controls.minPolarAngle = Math.PI / 2 - 0.55;
    controls.maxPolarAngle = Math.PI / 2 + 0.05;
    controls.autoRotate = false;
    controls.autoRotateSpeed = 2.2;
    ui.btnDressAuto.classList.remove('active');
    ui.dressSheet.classList.remove('folded');

    const v = dressViewPreset('full');
    controls.target.set(stand.x, getGroundY() + v.ty, stand.z);
    camera.fov = 38;
    camera.updateProjectionMatrix();
    camera.position.set(
      stand.x + Math.sin(yaw) * v.dist * 0.985,
      getGroundY() + v.ty + 0.22,
      stand.z + Math.cos(yaw) * v.dist * 0.985,
    );
    camera.lookAt(controls.target);
    renderDressUI();
    showToast('🪞 试衣间：拖动旋转 · 双指/滚轮缩放 · 点击色块即时换装', 3600);
  });
}

function exitDressMode() {
  if (!dress.active) return;
  withFade(() => {
    const s = dress.saved;
    dress.active = false;
    dress.tween = null;
    dress.virtualCam = null;
    controls.autoRotate = false;
    if (s) {
      controls.minDistance = s.minD; controls.maxDistance = s.maxD;
      controls.minPolarAngle = s.minP; controls.maxPolarAngle = s.maxP;
      controls.enablePan = s.pan;
      camera.fov = s.fov;
      camera.updateProjectionMatrix();
    }
    boutiqueStore.exitDress();
    const front = boutiqueStore.getBoothFrontPos();
    protagonist.root.position.set(front.x, getGroundY(), front.z);
    const yaw = boutiqueStore.getBoothFacingYaw();
    protagonist.setFacingYaw(yaw);
    walkState.yaw = yaw + Math.PI;
    walkState.pitch = -0.04;
    document.body.classList.remove('dressing');
    ui.dressUI.classList.add('hidden');
    insideBoutiqueFlag = true;
    setNavMode('walk', true);
    snapCameraToProtagonist(true);
  });
}

ui.btnDressExit.addEventListener('click', exitDressMode);
ui.btnDressFold.addEventListener('click', () => ui.dressSheet.classList.toggle('folded'));
ui.btnDressAuto.addEventListener('click', () => {
  dress.auto = !dress.auto;
  controls.autoRotate = dress.auto;
  ui.btnDressAuto.classList.toggle('active', dress.auto);
});
controls.addEventListener('start', () => {
  if (dress.active && dress.auto) {
    dress.auto = false;
    controls.autoRotate = false;
    ui.btnDressAuto.classList.remove('active');
  }
  if (dress.active) dress.tween = null;
});
ui.dressUI.addEventListener('click', (e) => {
  const view = e.target.closest('[data-dview]');
  if (view) {
    const v = view.dataset.dview;
    const yaw = boutiqueStore.getBoothFacingYaw();
    if (v === 'front') startDressTween({ az: yaw });
    else if (v === 'side') startDressTween({ az: yaw + Math.PI / 2 });
    else if (v === 'back') startDressTween({ az: yaw + Math.PI });
    else startDressTween({ ...dressViewPreset(v) });
    return;
  }
  const zoom = e.target.closest('[data-dzoom]');
  if (zoom) {
    const off = (dress.virtualCam || camera.position).clone().sub(controls.target);
    const d = THREE.MathUtils.clamp(off.length() * (zoom.dataset.dzoom === 'in' ? 0.78 : 1.28), controls.minDistance, controls.maxDistance);
    startDressTween({ dist: d });
    return;
  }
  const g = e.target.closest('[data-g]');
  if (g) {
    for (const b of ui.genderBar.querySelectorAll('[data-gender]')) b.classList.toggle('active', b.dataset.gender === g.dataset.g);
    protagonist.setGender(g.dataset.g);
    protagonist.root.visible = true;
    const v = dressViewPreset('full');
    startDressTween({ ...v });
    renderDressUI();
    return;
  }
  const tab = e.target.closest('[data-tab]');
  if (tab) { dress.tab = tab.dataset.tab; renderDressUI(); return; }
  const look = e.target.closest('[data-look]');
  if (look) {
    protagonist.applyLook(look.dataset.look);
    renderDressUI();
    return;
  }
  const sw = e.target.closest('[data-opt]');
  if (sw) {
    protagonist.setOutfitPart(sw.dataset.slot, sw.dataset.opt);
    renderDressUI();
  }
});

// Real-time 24h TOD Slider + Quick Period Chips + Auto-Cycle
ui.rngTod.addEventListener('input', () => {
  todAutoPlay = false;
  ui.chkTodAuto.checked = false;
  currentTodHours = parseFloat(ui.rngTod.value);
  applyEnvironment({ rebuildIBL: false });
});
ui.rngTod.addEventListener('change', () => {
  currentTodHours = parseFloat(ui.rngTod.value);
  applyEnvironment({ rebuildIBL: true });
});
ui.todBar.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tod]');
  if (!btn) return;
  todAutoPlay = false;
  ui.chkTodAuto.checked = false;
  currentTodHours = parseFloat(btn.dataset.tod);
  applyEnvironment({ rebuildIBL: true });
});
ui.chkTodAuto.addEventListener('change', () => {
  todAutoPlay = ui.chkTodAuto.checked;
  if (todAutoPlay) showToast('已开启 24h 日夜时间流逝');
});

// Real-time Weather Presets + Intensity & Wetness Sliders
ui.weatherBar.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-weather]');
  if (!btn) return;
  setWeatherPreset(btn.dataset.weather);
  const wp = WEATHER_PRESETS[btn.dataset.weather];
  showToast(`已切换天气：${wp.label}`);
});
ui.rngWeatherInt.addEventListener('input', () => {
  const v = parseInt(ui.rngWeatherInt.value, 10);
  currentWeatherInt = v / 100;
  ui.valWeatherInt.textContent = `${v}%`;
  applyEnvironment({ rebuildIBL: false });
});
ui.rngWeatherInt.addEventListener('change', () => applyEnvironment({ rebuildIBL: true }));

ui.rngWetness.addEventListener('input', () => {
  const v = parseInt(ui.rngWetness.value, 10);
  currentWetness = v / 100;
  ui.valWetness.textContent = `${v}%`;
  ui.chkWet.checked = currentWetness > 0.02;
  libs.roadUniforms.uWetness.value = currentWetness;
  libs.roadUniforms.uReflOn.value = currentWetness > 0.02 ? 1.0 : 0.0;
});

ui.btnAudio.addEventListener('click', () => {
  const next = !ambientAudio.isEnabled();
  ambientAudio.setEnabled(next);
  ui.btnAudio.textContent = next ? '音效·开' : '音效';
  showToast(next ? '已开启程序化黄昏环境音（晚风 + 电车铁轨声）' : '已静音');
});

ui.btnMode.addEventListener('click', () => {
  setNavMode(navMode === 'walk' ? 'orbit' : 'walk', false);
  showToast(navMode === 'walk' ? '街头漫游：左下摇杆/WASD 移动，滑屏转向' : '全景环绕：单指旋转，双指缩放');
});

function toggleDrawer(force) {
  const open = force !== undefined ? force : ui.drawer.classList.contains('hidden');
  ui.drawer.classList.toggle('hidden', !open);
  ui.btnDrawer.setAttribute('aria-expanded', String(open));
}
ui.btnDrawer.addEventListener('click', () => toggleDrawer());
ui.btnCloseDrawer.addEventListener('click', () => toggleDrawer(false));

ui.chkInterior.addEventListener('change', () => {
  libs.bldUniforms.uInteriorOn.value = ui.chkInterior.checked ? 1.0 : 0.0;
});
ui.chkBloom.addEventListener('change', () => {
  renderer.toneMapping = ui.chkBloom.checked ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = currentMood.exposure;
});
ui.chkWet.addEventListener('change', () => {
  currentWetness = ui.chkWet.checked ? Math.max(currentWetness, 0.78) : 0.0;
  ui.rngWetness.value = String(Math.round(currentWetness * 100));
  ui.valWetness.textContent = `${Math.round(currentWetness * 100)}%`;
  libs.roadUniforms.uWetness.value = currentWetness;
  libs.roadUniforms.uReflOn.value = ui.chkWet.checked ? 1.0 : 0.0;
});
ui.chkAO.addEventListener('change', () => {
  libs.bldUniforms.uAOOn.value = ui.chkAO.checked ? 1.0 : 0.0;
  libs.bldUniforms.uRimStr.value = ui.chkAO.checked ? currentMood.rimStrength : 0.0;
});
ui.chkOutlines.addEventListener('change', () => {
  if (city) city.outlinesGroup.visible = ui.chkOutlines.checked;
  if (customGlbOutlines) customGlbOutlines.visible = ui.chkOutlines.checked;
});
ui.chkPoles.addEventListener('change', () => {
  if (city) city.polesGroup.visible = ui.chkPoles.checked;
});
ui.chkProps.addEventListener('change', () => {
  if (city) city.propsGroup.visible = ui.chkProps.checked;
});

// Cinema Lens Focal Length Switcher (35mm / 50mm / 85mm telephoto compression!)
const LENS_FOV = { '35': 55, '50': 38, '85': 24 };
ui.lensBar.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-lens]');
  if (!btn) return;
  for (const b of ui.lensBar.querySelectorAll('[data-lens]')) b.classList.toggle('active', b === btn);
  const fov = LENS_FOV[btn.dataset.lens] || 55;
  camera.fov = fov;
  camera.updateProjectionMatrix();
  showToast(`已切换 ${btn.dataset.lens}mm 电影焦段`);
});

const osmSourceBtns = Array.from(document.querySelectorAll('[data-source]'));
osmSourceBtns.forEach((btn) => {
  btn.addEventListener('click', async () => {
    const src = btn.dataset.source;
    osmSourceBtns.forEach((b) => b.classList.toggle('active', b === btn));

    if (src === 'builtin') {
      await loadBuiltin();
      goToPreset('overview');
      showToast('已切换回内置下北沢街区');
      return;
    }

    showToast('正在从 OpenStreetMap 拉取真实街区…', 0);
    try {
      const data = await fetchLiveOSM(src);
      mountDistrict(data);
      goToPreset('overview');
      showToast(`加载完成：${data.meta.name}（${city.stats.core} 栋建筑）`);
    } catch (err) {
      showToast(`OSM 拉取失败：${err.message}`, 3600);
    }
  });
});

ui.btnExport.addEventListener('click', () => {
  if (!activeData) return;
  const blob = new Blob([JSON.stringify(activeData)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${activeData.meta?.source || 'district'}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('已导出 JSON，可用 scripts/blender_import.py 导入 Blender');
});

/* ---------- Phase 2 Bridge: Load Mac mini M4 Blender/PLATEAU .glb into this HDR Sunset Pipeline ---------- */
let customGlbRoot = null;
let customGlbWetMeshes = [];
let customGlbGiMats = [];
let customGlbEmisMats = [];
let customGlbPointLights = [];
let customGlbGiTex = null;
let customGlbOutlines = null;
const giTexLoader = new THREE.TextureLoader();
const rgbeLoader = new RGBELoader();

function ensureRoadEdgeAttr(geo, val) {
  if (!geo.attributes.aRoadEdge) {
    const arr = new Float32Array(geo.attributes.position.count).fill(val);
    geo.setAttribute('aRoadEdge', new THREE.BufferAttribute(arr, 1));
  }
}

async function loadGLBScene(url, label = 'Blender GLB 模型') {
  showToast(`正在加载 ${label}…`, 0);
  try {
    // Load Cycles M4 Metal baked RGB GI lightmap + real PolyHaven evening sky HDRI in parallel
    const isRepoDistrict = /district\.glb/i.test(url);
    const giUrl = isRepoDistrict ? './assets/lightmap_gi.webp?v=9' : null;
    const hdrUrl = './assets/dusk_sky.hdr?v=9';
    const [gltf, giTex, hdrTex] = await Promise.all([
      gltfLoader.loadAsync(url),
      giUrl ? giTexLoader.loadAsync(giUrl).catch(() => null) : Promise.resolve(null),
      realisticHdrTex ? Promise.resolve(realisticHdrTex) : rgbeLoader.loadAsync(hdrUrl).catch(() => null),
    ]);
    if (customGlbRoot) {
      scene.remove(customGlbRoot);
      customGlbRoot.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    if (customGlbGiTex) {
      customGlbGiTex.dispose();
      customGlbGiTex = null;
    }
    customGlbWetMeshes = [];
    customGlbGiMats = [];
    customGlbEmisMats = [];
    customGlbPointLights = [];
    customGlbOutlines = null;
    if (city) {
      scene.remove(city.root);
      city = null;
    }

    // Mount real photographed PolyHaven dusk HDRI sky (replacing cartoon pink sky in realistic mode!)
    if (hdrTex) {
      hdrTex.minFilter = THREE.LinearFilter;
      hdrTex.magFilter = THREE.LinearFilter;
      realisticHdrTex = hdrTex;
      if (!realisticSky) {
        realisticSky = createRealisticHDRISky(hdrTex);
        scene.add(realisticSky.mesh);
      }
      sky.mesh.visible = false;
    }

    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (giTex) {
      giTex.colorSpace = THREE.SRGBColorSpace;
      giTex.flipY = false;
      giTex.channel = 1;
      giTex.anisotropy = Math.min(4, maxAniso);
      giTex.needsUpdate = true;
      customGlbGiTex = giTex;
    }

    const root = gltf.scene;
    const wetPatched = new Set();
    const giPatched = new Set();
    const microPatched = new Set();
    let meshCount = 0;

    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      meshCount++;

      const n = (o.name || '').toLowerCase();
      const parentN = (o.parent?.name || '').toLowerCase();
      const matName = (o.material?.name || '').toLowerCase();

      // Sync outer real PLATEAU Tokyo skyline to realistic cool urban twilight tone
      if (n.includes('skyline') || matName.includes('skyline')) {
        o.material = libs.skylineMat;
        o.castShadow = false;
        return;
      }

      // Leave outer dark ground apron matte & excluded from hero road puddles / GI
      if (n.includes('apron') || matName.includes('apron')) {
        o.castShadow = false;
        return;
      }

      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const hasUv1 = Boolean(o.geometry?.attributes?.uv1);

      // Enable 8x anisotropic filtering on all 2K textures so grazing alley walls & asphalt stay razor-sharp!
      for (const m of mats) {
        if (!m) continue;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
          if (m[k] && m[k].anisotropy < maxAniso) {
            m[k].anisotropy = maxAniso;
            m[k].needsUpdate = true;
          }
        }
      }

      // Attach M4 Metal Cycles path-traced RGB GI lightmap to every hero alley mesh (UV2 = TEXCOORD_1)
      if (giTex && hasUv1) {
        for (const m of mats) {
          if (!m || giPatched.has(m)) continue;
          m.aoMap = null;
          m.lightMap = giTex;
          m.lightMapIntensity = 2.60 * Math.PI;
          m.needsUpdate = true;
          customGlbGiMats.push(m);
          giPatched.add(m);
        }
      }

      // Inject real-time planar wet puddle reflections + raindrop ripples DIRECTLY onto the artist road
      // while preserving its 2K artist asphalt/curb textures AND our M4 Metal baked Cycles GI!
      const isArtistRoad =
        n === 'object_290' ||
        (matName === 'ground') ||
        (parentN.includes('ground') && !n.includes('apron'));

      if (isArtistRoad) {
        o.castShadow = false;
        customGlbWetMeshes.push(o);
        for (const m of mats) {
          if (!m || wetPatched.has(m)) continue;
          injectWetReflectionOnArtistRoad(m, libs.roadUniforms);
          wetPatched.add(m);
        }
        return;
      }

      // Realistic PBR specular differentiation + world-space micro-detail normal/roughness breakup
      for (const m of mats) {
        if (!m || microPatched.has(m)) continue;
        const mn = (m.name || '').toLowerCase();
        const hasEmis = Boolean(m.emissiveMap);
        const isProp = mn.startsWith('props') || mn.includes('pole');
        // Glass windows & backlit acrylic signs get strong real-cloud reflections; metal props get crisp rim glints; stucco stays subtle
        m.envMapIntensity = hasEmis ? 0.88 : (isProp ? 0.62 : 0.36);
        if (hasEmis) {
          customGlbEmisMats.push({ mat: m, base: m.emissiveIntensity || 2.6 });
        }
        injectRealisticMicroDetail(m, hasEmis);
        microPatched.add(m);
      }
    });

    if (giTex) {
      // With full Cycles GI baked into lightmap_gi.webp, add subtle specular/night accent point lights
      // modulated dynamically by TOD (dim at midday, warm atmospheric glow at dusk & midnight!)
      const specWarm = new THREE.PointLight(0xffb464, 1.35, 11.0, 2.0);
      specWarm.position.set(0.0, 2.85, 1.8);
      root.add(specWarm);
      customGlbPointLights.push({ light: specWarm, base: 1.35 });

      const specCool = new THREE.PointLight(0xd4e8ff, 1.15, 6.0, 2.0);
      specCool.position.set(0.95, 1.35, 6.5);
      root.add(specCool);
      customGlbPointLights.push({ light: specCool, base: 1.15 });
    } else {
      // Fallback real-time lights if user drags a custom GLB without a GI lightmap
      const keyLamp = new THREE.PointLight(0xffae56, 5.2, 13.0, 2.0);
      keyLamp.position.set(0.0, 2.85, 1.8);
      keyLamp.castShadow = true;
      keyLamp.shadow.mapSize.set(1024, 1024);
      keyLamp.shadow.bias = -0.0025;
      keyLamp.shadow.radius = 2.5;
      root.add(keyLamp);
      customGlbPointLights.push({ light: keyLamp, base: 5.2 });

      const lanternGlow = new THREE.PointLight(0xff5e36, 4.2, 6.2, 2.0);
      lanternGlow.position.set(0.65, 2.35, -1.6);
      root.add(lanternGlow);
      customGlbPointLights.push({ light: lanternGlow, base: 4.2 });

      const vendGlow = new THREE.PointLight(0xcce4ff, 3.8, 5.5, 2.0);
      vendGlow.position.set(0.95, 1.35, 6.5);
      root.add(vendGlow);
      customGlbPointLights.push({ light: vendGlow, base: 3.8 });
    }

    // Tighten directional sun shadow frustum to +-18m -> 8x sharper shadows (1.7cm texels!) inside 1:1 alley!
    Object.assign(sunLight.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 2, far: 110 });
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.015;
    sunLight.shadow.camera.updateProjectionMatrix();

    // Auto-frame & rest cleanly on y = 0
    const box = new THREE.Box3().setFromObject(root);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    root.position.set(-center.x, -box.min.y, -center.z);
    scene.add(root);
    customGlbRoot = root;

    // Mount Enterable GTA6-level Japanese Konbini right on the open South-East street corner of the Tokyo alley!
    // Alley ends at z=+8.02; Konbini spans x=[1.8..7.2], z=[8.6..14.4], automatic glass doors facing -X at x=+1.8, z=+11.5!
    mountKonbini(new THREE.Vector3(4.5, 0.052, 11.5), -Math.PI * 0.5);
    // 对面 (西侧) 新增 FURUGI 古着店：X ∈ [-9.7, -3.5], Z ∈ [8.1, 15.1]，店门朝 +X (x = -3.5, z = 11.6)
    mountBoutique(new THREE.Vector3(-6.6, 0.052, 11.6), Math.PI * 0.5);

    controls.minDistance = 2.0;
    applyMood(currentMoodKey);

    if (size.x > 100 && size.z > 100) {
      goToPreset('shotengai', true);
    } else {
      const span = Math.max(size.x, size.z, 20);
      camera.position.set(span * 0.52, Math.max(12, size.y * 1.4), span * 0.56);
      controls.target.set(0, Math.min(4, size.y * 0.25), 0);
      setNavMode('orbit', true);
    }

    ui.title.textContent = label;
    updateMetaBadge();
    showToast(giTex
      ? `已加载 ${label}（2K 贴图 + M4 GI + 实时 TOD/天气）`
      : `已加载 ${label}（实时雨后倒影 + 实时 TOD/天气）`);
  } catch (err) {
    showToast(`GLB 加载失败：${err.message || '请先在 Mac mini M4 导出 assets/district.glb'}`, 4000);
  }
}

ui.btnLoadGlb.addEventListener('click', () => loadGLBScene('./assets/district.glb', 'Blender 实景街区'));
ui.btnPickGlb.addEventListener('click', () => ui.fileGlb.click());
ui.fileGlb.addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  loadGLBScene(url, f.name.replace(/\.(glb|gltf)$/i, '')).finally(() => URL.revokeObjectURL(url));
});

/* ---------- 2D Polygon Sliding Wall Collision (防穿墙) ---------- */
function pointInPoly(px, pz, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (((zi > pz) !== (zj > pz)) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function resolveWalkCollision(x, z, radius = 0.9) {
  if (!city || !city.colliders || !ui.chkCollide.checked) return { x, z };
  let rx = x, rz = z;
  for (let pass = 0; pass < 2; pass++) {
    for (const c of city.colliders) {
      if (rx < c.minX - radius || rx > c.maxX + radius || rz < c.minZ - radius || rz > c.maxZ + radius) continue;
      const poly = c.poly;
      const inside = pointInPoly(rx, rz, poly);

      // Find closest point on polygon boundary
      let bestDist2 = Infinity, bestCx = rx, bestCz = rz;
      for (let i = 0; i < poly.length; i++) {
        const [ax, az] = poly[i];
        const [bx, bz] = poly[(i + 1) % poly.length];
        const vx = bx - ax, vz = bz - az;
        const len2 = vx * vx + vz * vz;
        const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((rx - ax) * vx + (rz - az) * vz) / len2)) : 0;
        const cx = ax + vx * t, cz = az + vz * t;
        const d2 = (rx - cx) ** 2 + (rz - cz) ** 2;
        if (d2 < bestDist2) { bestDist2 = d2; bestCx = cx; bestCz = cz; }
      }

      const dist = Math.sqrt(bestDist2);
      if (inside) {
        // Push outward past nearest wall edge
        const nx = bestCx - rx, nz = bestCz - rz;
        const nLen = Math.hypot(nx, nz) || 1;
        rx = bestCx + (nx / nLen) * radius;
        rz = bestCz + (nz / nLen) * radius;
      } else if (dist < radius && dist > 1e-5) {
        // Slide smoothly along exterior wall
        const push = (radius - dist) / dist;
        rx += (rx - bestCx) * push;
        rz += (rz - bestCz) * push;
      }
    }
  }
  return { x: rx, z: rz };
}

/* ---------- Resize ---------- */
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio, MAX_DPR);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  hdrPipeline.setSize(w, h, dpr);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

/* ---------- Main Loop ---------- */
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const moveFwd = new THREE.Vector3();
const moveRight = new THREE.Vector3();
let lastTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  const elapsed = now / 1000;

  sky.uniforms.uTime.value = elapsed;
  libs.roadUniforms.uTime.value = elapsed;
  if (todAutoPlay) {
    currentTodHours = (currentTodHours + dt * 0.45) % 24;
    applyEnvironment({ rebuildIBL: false });
  }
  weatherFX.update(dt, elapsed, camera.position, customGlbRoot ? 1.0 : 2.6);
  if (city) {
    city.update(dt, elapsed);
    const ti = city.getTrainInfo(camera.position);
    ambientAudio.update(dt, ti.dist, ti.visible);
  }

  if (camTween) {
    const k = Math.min(1, (now - camTween.startTime) / camTween.dur);
    const ease = k * k * (3 - 2 * k);
    camera.position.lerpVectors(camTween.startPos, camTween.endPos, ease);
    const lookAt = new THREE.Vector3().lerpVectors(camTween.startTarget, camTween.endTarget, ease);
    camera.fov = THREE.MathUtils.lerp(camTween.startFov, camTween.endFov, ease);
    camera.updateProjectionMatrix();
    camera.lookAt(lookAt);
    controls.target.copy(lookAt);

    if (k >= 1) {
      const wantWalk = camTween.endWalk;
      camTween = null;
      setNavMode(wantWalk ? 'walk' : 'orbit', true);
      if (wantWalk) syncWalkAnglesFromCamera();
    }
  } else if (navMode === 'walk') {
    let fwd = shopOpen ? 0 : walkState.joyY;
    let strafe = shopOpen ? 0 : walkState.joyX;
    if (!shopOpen) {
      if (walkState.keys.has('w') || walkState.keys.has('arrowup')) fwd += 1;
      if (walkState.keys.has('s') || walkState.keys.has('arrowdown')) fwd -= 1;
      if (walkState.keys.has('d') || walkState.keys.has('arrowright')) strafe += 1;
      if (walkState.keys.has('a') || walkState.keys.has('arrowleft')) strafe -= 1;
    }

    const inputMag = Math.hypot(fwd, strafe);
    let moveSpeed = 0;
    let targetYaw = null;

    if (inputMag > 0.02) {
      const inv = inputMag > 1 ? 1 / inputMag : 1;
      const nf = fwd * inv;
      const ns = strafe * inv;
      const sprint = walkState.keys.has('shift') || inputMag > 0.92 ? 1.32 : 1.0;
      const baseSpeed = customGlbRoot ? 2.6 : 6.2;
      moveSpeed = baseSpeed * Math.min(1, inputMag) * sprint;

      moveFwd.set(-Math.sin(walkState.yaw), 0, -Math.cos(walkState.yaw));
      moveRight.set(Math.cos(walkState.yaw), 0, -Math.sin(walkState.yaw));
      const vx = moveFwd.x * nf + moveRight.x * ns;
      const vz = moveFwd.z * nf + moveRight.z * ns;
      targetYaw = Math.atan2(vx, vz);

      const p = protagonist.root.position;
      let nx = THREE.MathUtils.clamp(p.x + vx * moveSpeed * dt, -122, 122);
      let nz = THREE.MathUtils.clamp(p.z + vz * moveSpeed * dt, -122, 122);

      if (customGlbRoot && ui.chkCollide.checked) {
        // Keep protagonist cleanly inside the 1:1 Tokyo alley corridor & south Konbini street plaza
        nz = THREE.MathUtils.clamp(nz, -6.1, 15.0);
        if (nz < 8.15) {
          nx = THREE.MathUtils.clamp(nx, -0.82, 0.82);
        } else {
          nx = THREE.MathUtils.clamp(nx, -9.5, 7.05);
        }
      } else {
        const resolved = resolveWalkCollision(nx, nz, 0.55);
        nx = resolved.x;
        nz = resolved.z;
      }

      p.set(nx, getGroundY(), nz);
      if (konbiniStore && ui.chkCollide.checked) {
        konbiniStore.resolveCollision(p, 0.34);
      }
      if (boutiqueStore && ui.chkCollide.checked) {
        boutiqueStore.resolveCollision(p, 0.34);
      }
    }

    protagonist.update(dt, elapsed, moveSpeed, targetYaw);

    if (konbiniStore) {
      const kStatus = konbiniStore.update(dt, elapsed, protagonist.root.position);
      insideKonbiniFlag = kStatus.inside;
      nearClerkFlag = kStatus.nearClerk;
    }
    if (boutiqueStore) {
      const bStatus = boutiqueStore.update(dt, elapsed, protagonist.root.position);
      insideBoutiqueFlag = bStatus.inside;
      nearBoothFlag = bStatus.nearBooth;
    }
    refreshInteractPrompt();

    if (camView === 'first') {
      euler.set(walkState.pitch, walkState.yaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(euler);
      snapCameraToProtagonist(true);
    } else {
      snapCameraToProtagonist(false);
    }
  } else {
    protagonist.update(dt, elapsed, 0, null);
    if (konbiniStore) {
      konbiniStore.update(dt, elapsed, protagonist.root.position);
    }
    nearClerkFlag = false;
    nearBoothFlag = false;
    if (boutiqueStore) boutiqueStore.update(dt, elapsed, protagonist.root.position);
    promptMode = null;
    ui.interactPrompt.classList.add('hidden');
    if (dress.active && dress.virtualCam) camera.position.copy(dress.virtualCam);
    if (dress.active) stepDressCamera();
    controls.update();
    if (dress.active && boutiqueStore) {
      // 轨道相机在“虚拟位置”自由旋转；渲染时夹在店内，并用加宽 FOV 保持人物取景大小
      dress.virtualCam = (dress.virtualCam || new THREE.Vector3()).copy(camera.position);
      const d0 = camera.position.distanceTo(controls.target);
      boutiqueStore.clampCameraToInterior(camera.position);
      const d1 = Math.max(0.5, camera.position.distanceTo(controls.target));
      const wantFov = THREE.MathUtils.clamp((2 * Math.atan(Math.tan((38 * Math.PI / 180) / 2) * (d0 / d1)) * 180) / Math.PI, 38, 68);
      if (Math.abs(camera.fov - wantFov) > 0.05) {
        camera.fov += (wantFov - camera.fov) * 0.25;
        camera.updateProjectionMatrix();
      }
      camera.lookAt(controls.target);
    }
  }

  // Real-Time Planar Reflection Pass (skip inside Konbini to save iOS GPU memory & boost FPS!)
  const wetHideTargets = city ? [city.roadsGroup] : customGlbWetMeshes;
  if (wetHideTargets.length > 0 && ui.chkWet.checked && !insideKonbiniFlag && !insideBoutiqueFlag && !dress.active && camera.position.y < 65) {
    const ok = planarReflector.render(renderer, scene, camera, wetHideTargets, 0.42);
    libs.roadUniforms.uReflOn.value = ok ? 1.0 : 0.0;
  } else {
    libs.roadUniforms.uReflOn.value = 0.0;
  }

  // Render HDR Scene + Multi-Pass Bloom + Volumetric Sunset God Rays + AgX Tone Mapping
  const isGlbView = Boolean(customGlbRoot);
  hdrPipeline.render(scene, camera, currentMood.sunDir, {
    bloomEnabled: ui.chkBloom.checked,
    bloomStrength: isGlbView ? currentMood.bloomStrength * 0.50 : currentMood.bloomStrength,
    godRayStrength: (ui.chkGodRays.checked && !isGlbView) ? currentMood.godRayStrength : 0.0,
    exposure: isGlbView ? currentMood.exposure * 1.02 : currentMood.exposure,
    sunColor: currentMood.sunColor,
    realisticMode: isGlbView,
    time: elapsed,
  });
}

/* ---------- Boot ---------- */
const glbParam = new URLSearchParams(window.location.search).get('glb');
if (glbParam) {
  applyMood('magic');
  loadGLBScene(glbParam, '東京・路地裏实景').then(() => requestAnimationFrame(animate));
} else {
  loadBuiltin().then(() => {
    goToPreset('overview', true);
    requestAnimationFrame(animate);
  });
}
