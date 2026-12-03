import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  MOODS,
  createAnimeSky,
  createMaterialLibrary,
  createToonGradient,
  updateSignGlow,
} from './animeMaterials.js';
import { buildCityScene } from './cityBuilder.js';
import { fetchLiveOSM } from './osmLoader.js';

/* =========================================================
 *  下北沢・黄昏 3D — 主场景、相机机位、手机漫游与时段切换
 * ========================================================= */

const $ = (id) => document.getElementById(id);
const ui = {
  canvas: $('scene'),
  title: $('district-title'),
  meta: $('district-meta'),
  btnMode: $('btn-mode'),
  btnDrawer: $('btn-drawer'),
  btnCloseDrawer: $('btn-close-drawer'),
  drawer: $('drawer'),
  cameraBar: $('camera-bar'),
  moodBar: $('mood-bar'),
  joystick: $('joystick'),
  joyKnob: $('joy-knob'),
  chkOutlines: $('chk-outlines'),
  chkPoles: $('chk-poles'),
  chkProps: $('chk-props'),
  btnExport: $('btn-export'),
  toast: $('toast'),
};

/* ---------- Renderer ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: ui.canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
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

/* ---------- Lighting & Sky ---------- */
let currentMoodKey = 'sunset';
let currentMood = MOODS[currentMoodKey];

const sky = createAnimeSky(currentMood);
scene.add(sky.mesh);

const hemiLight = new THREE.HemisphereLight(currentMood.hemiSky, currentMood.hemiGround, currentMood.hemiIntensity);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(currentMood.sunColor, currentMood.sunIntensity);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
Object.assign(sunLight.shadow.camera, { left: -135, right: 135, top: 135, bottom: -135, near: 10, far: 360 });
sunLight.shadow.bias = -0.0007;
sunLight.shadow.normalBias = 0.04;
scene.add(sunLight);

// Cool anime bounce fill light from opposite sky hemisphere (keeps shadows luminous violet-blue!)
const fillLight = new THREE.DirectionalLight(currentMood.fillColor, currentMood.fillIntensity);
fillLight.position.set(80, 60, 90);
scene.add(fillLight);

scene.fog = new THREE.Fog(currentMood.fogColor, currentMood.fogNear, currentMood.fogFar);

const toonGrad = createToonGradient();
const libs = createMaterialLibrary(toonGrad, currentMood);

/* ---------- Camera Presets ---------- */
const CAM_PRESETS = {
  overview: {
    pos: new THREE.Vector3(78, 46, 86),
    target: new THREE.Vector3(-8, 6, -4),
    fov: 46,
    walk: false,
  },
  shotengai: {
    // Eye-level on Minamiguchi Shotengai looking NE toward station & sunset glow
    pos: new THREE.Vector3(-56, 2.0, 64),
    target: new THREE.Vector3(-12, 5.5, 14),
    fov: 56,
    walk: true,
  },
  viaduct: {
    // Standing in station plaza looking NW up at the elevated Keio viaduct & train against sunset clouds
    pos: new THREE.Vector3(12, 2.1, 18),
    target: new THREE.Vector3(-38, 9.2, -5),
    fov: 55,
    walk: true,
  },
  alley: {
    // Eye-level inside narrow Suzunari Yokocho alley looking north toward sunset glow
    pos: new THREE.Vector3(19.2, 1.85, 42),
    target: new THREE.Vector3(19.6, 4.4, -22),
    fov: 58,
    walk: true,
  },
};

/* ---------- State ---------- */
let city = null;
let activeData = null;
let builtinCache = null;
let navMode = 'orbit'; // 'orbit' | 'walk'
let camTween = null;

// Walk mode orientation & movement
const walkState = {
  yaw: 0,
  pitch: 0,
  keys: new Set(),
  joyX: 0,
  joyY: 0,
  lookPointer: null,
  lastX: 0,
  lastY: 0,
};

function showToast(msg, duration = 2600) {
  ui.toast.textContent = msg;
  ui.toast.classList.remove('hidden');
  clearTimeout(showToast._t);
  if (duration > 0) {
    showToast._t = setTimeout(() => ui.toast.classList.add('hidden'), duration);
  }
}

/* ---------- Apply Mood ---------- */
function applyMood(key) {
  currentMoodKey = key;
  currentMood = MOODS[key];
  const m = currentMood;

  renderer.toneMappingExposure = m.exposure;
  sunLight.position.copy(m.sunDir).multiplyScalar(170);
  sunLight.color.setHex(m.sunColor);
  sunLight.intensity = m.sunIntensity;

  hemiLight.color.setHex(m.hemiSky);
  hemiLight.groundColor.setHex(m.hemiGround);
  hemiLight.intensity = m.hemiIntensity;

  fillLight.color.setHex(m.fillColor);
  fillLight.intensity = m.fillIntensity;

  scene.fog.color.setHex(m.fogColor);
  scene.fog.near = m.fogNear;
  scene.fog.far = m.fogFar;

  sky.uniforms.uTop.value.setHex(m.skyTop);
  sky.uniforms.uMid.value.setHex(m.skyMid);
  sky.uniforms.uHorizon.value.setHex(m.skyHorizon);
  sky.uniforms.uCloudDark.value.setHex(m.cloudDark);
  sky.uniforms.uCloudLit.value.setHex(m.cloudLit);
  sky.uniforms.uSunDir.value.copy(m.sunDir);

  libs.skylineMat.color.setHex(m.skylineColor);
  libs.outlineMat.color.setHex(m.outlineColor);
  for (const mat of libs.litMaterials) {
    mat.emissiveIntensity = mat === libs.shopfrontMat ? m.windowGlow * 1.15 : mat === libs.vendEmisMat ? m.lampGlow * 0.75 : m.windowGlow;
  }
  updateSignGlow(m.lampGlow);

  if (city) {
    for (const sp of city.lampSprites) sp.material.opacity = Math.min(1, m.lampGlow * 0.58);
    city.dustMat.opacity = key === 'bluehour' ? 0.25 : 0.55;
  }

  for (const btn of ui.moodBar.querySelectorAll('.mood-btn')) {
    btn.classList.toggle('active', btn.dataset.mood === key);
  }
}

/* ---------- Load & Build City ---------- */
function mountDistrict(data) {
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

/* ---------- Navigation Mode Switching ---------- */
function syncWalkAnglesFromCamera() {
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  walkState.yaw = Math.atan2(-dir.x, -dir.z);
  walkState.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.85, 0.85));
}

function setNavMode(mode, keepPos = true) {
  navMode = mode;
  controls.enabled = mode === 'orbit';
  ui.joystick.classList.toggle('hidden', mode !== 'walk');
  ui.btnMode.textContent = mode === 'walk' ? '切回环绕' : '街头漫游';

  if (mode === 'walk') {
    if (!keepPos || camera.position.y > 14) {
      camera.position.set(-56, 2.0, 64);
      camera.lookAt(-12, 5.5, 14);
    } else {
      camera.position.y = Math.max(1.8, Math.min(camera.position.y, 4.0));
    }
    syncWalkAnglesFromCamera();
  } else {
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    controls.target.copy(camera.position).addScaledVector(fwd, 24);
    controls.target.y = Math.max(2, controls.target.y);
  }
}

function goToPreset(name, instant = false) {
  const p = CAM_PRESETS[name];
  if (!p) return;

  for (const btn of ui.cameraBar.querySelectorAll('.dock-btn')) {
    btn.classList.toggle('active', btn.dataset.cam === name);
  }

  if (instant) {
    camera.fov = p.fov;
    camera.updateProjectionMatrix();
    camera.position.copy(p.pos);
    controls.target.copy(p.target);
    camera.lookAt(p.target);
    setNavMode(p.walk ? 'walk' : 'orbit', true);
    if (p.walk) syncWalkAnglesFromCamera();
    return;
  }

  const startPos = camera.position.clone();
  const startTarget = navMode === 'orbit'
    ? controls.target.clone()
    : camera.position.clone().addScaledVector(camera.getWorldDirection(new THREE.Vector3()), 25);
  const startFov = camera.fov;

  camTween = {
    startTime: performance.now(),
    dur: 720,
    startPos,
    endPos: p.pos.clone(),
    startTarget,
    endTarget: p.target.clone(),
    startFov,
    endFov: p.fov,
    endWalk: p.walk,
  };
}

/* ---------- Walk Input (Mobile Touch + Desktop WASD) ---------- */
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
    walkState.keys.add(k);
  }
});
window.addEventListener('keyup', (e) => walkState.keys.delete(e.key.toLowerCase()));

// Look around by dragging canvas in walk mode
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

// Virtual joystick for phone thumb movement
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
  let dx = e.clientX - joyCenter.x;
  let dy = e.clientY - joyCenter.y;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
  ui.joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  walkState.joyX = dx / maxR;
  walkState.joyY = -dy / maxR;
});
function resetJoy(e) {
  if (e.pointerId !== joyPointer) return;
  joyPointer = null;
  walkState.joyX = 0;
  walkState.joyY = 0;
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
    applyMood(btn.dataset.mood);
    if (city) {
      ui.meta.textContent = `${city.stats.core} 栋建筑 · ${currentMood.label}`;
    }
  }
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

ui.chkOutlines.addEventListener('change', () => {
  if (city) city.outlinesGroup.visible = ui.chkOutlines.checked;
});
ui.chkPoles.addEventListener('change', () => {
  if (city) city.polesGroup.visible = ui.chkPoles.checked;
});
ui.chkProps.addEventListener('change', () => {
  if (city) city.propsGroup.visible = ui.chkProps.checked;
});

document.querySelector('.preset-grid').addEventListener('click', async (e) => {
  const btn = e.target.closest('.preset-btn');
  if (!btn) return;
  const src = btn.dataset.source;
  for (const b of document.querySelectorAll('.preset-btn')) b.classList.toggle('active', b === btn);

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
    showToast(`OSM 拉取失败（可能被限流或离线）：${err.message}`, 3600);
  }
});

ui.btnExport.addEventListener('click', () => {
  if (!activeData) return;
  const blob = new Blob([JSON.stringify(activeData)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(activeData.meta?.source || 'district')}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('已导出 JSON，可直接用 scripts/blender_import.py 导入 Blender');
});

/* ---------- Resize ---------- */
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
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
  if (city) city.update(dt, elapsed);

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
    euler.set(walkState.pitch, walkState.yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(euler);

    let fwd = walkState.joyY;
    let strafe = walkState.joyX;
    if (walkState.keys.has('w') || walkState.keys.has('arrowup')) fwd += 1;
    if (walkState.keys.has('s') || walkState.keys.has('arrowdown')) fwd -= 1;
    if (walkState.keys.has('d') || walkState.keys.has('arrowright')) strafe += 1;
    if (walkState.keys.has('a') || walkState.keys.has('arrowleft')) strafe -= 1;

    if (Math.abs(fwd) > 0.02 || Math.abs(strafe) > 0.02) {
      const speed = 11.5 * dt;
      moveFwd.set(-Math.sin(walkState.yaw), 0, -Math.cos(walkState.yaw));
      moveRight.set(Math.cos(walkState.yaw), 0, -Math.sin(walkState.yaw));
      camera.position.addScaledVector(moveFwd, fwd * speed);
      camera.position.addScaledVector(moveRight, strafe * speed);
      camera.position.x = THREE.MathUtils.clamp(camera.position.x, -122, 122);
      camera.position.z = THREE.MathUtils.clamp(camera.position.z, -122, 122);
      camera.position.y = 2.0;
    }
  } else {
    controls.update();
  }

  renderer.render(scene, camera);
}

/* ---------- Boot ---------- */
applyMood('sunset');
loadBuiltin().then(() => {
  goToPreset('overview', true);
  requestAnimationFrame(animate);
});
