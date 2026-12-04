import * as THREE from 'three';

/* =========================================================
 *  Saltline-inspired HDR Post-FX (HalfFloat Bloom + AgX)
 *  & Real-Time Planar Wet-Road Reflection Pass
 * ========================================================= */

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export function createHDRPipeline(renderer) {
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const makeRT = (w, h, withDepth = false) =>
    new THREE.WebGLRenderTarget(Math.max(16, w), Math.max(16, h), {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: withDepth,
      stencilBuffer: false,
    });

  let sceneRT = makeRT(64, 64, true);
  let bloomA = makeRT(32, 32, false);
  let bloomB = makeRT(32, 32, false);

  // 1. Bright-pass extraction shader (extracts HDR > 1.15: sun, glowing windows, signs, lamps)
  const brightMat = new THREE.ShaderMaterial({
    uniforms: {
      tInput: { value: null },
      uThreshold: { value: 1.18 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform float uThreshold;
      varying vec2 vUv;
      void main() {
        vec3 col = texture2D(tInput, vUv).rgb;
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float soft = smoothstep(uThreshold, uThreshold + 0.75, lum);
        gl_FragColor = vec4(col * soft, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });

  // 2. Separable 9-tap Gaussian blur shader
  const blurMat = new THREE.ShaderMaterial({
    uniforms: {
      tInput: { value: null },
      uDir: { value: new THREE.Vector2(1, 0) },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform vec2 uDir;
      varying vec2 vUv;
      void main() {
        vec3 acc = texture2D(tInput, vUv).rgb * 0.227027;
        acc += (texture2D(tInput, vUv + uDir * 1.384615).rgb + texture2D(tInput, vUv - uDir * 1.384615).rgb) * 0.316216;
        acc += (texture2D(tInput, vUv + uDir * 3.230769).rgb + texture2D(tInput, vUv - uDir * 3.230769).rgb) * 0.070270;
        gl_FragColor = vec4(acc, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });

  // 3. Final Composite: HDR Bloom + Volumetric Sunset God Rays + AgX Filmic Tone Mapping + Anime Color Grade
  const compMat = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null },
      tBloom: { value: null },
      uBloomStrength: { value: 0.38 },
      uGodRayStrength: { value: 0.32 },
      uExposure: { value: 1.15 },
      uSunUv: { value: new THREE.Vector2(0.5, 0.5) },
      uSunVis: { value: 0.0 },
      uSunColor: { value: new THREE.Color(0xffb86c) },
      uAspect: { value: 1.6 },
      uRealisticMode: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform sampler2D tBloom;
      uniform float uBloomStrength;
      uniform float uGodRayStrength;
      uniform float uExposure;
      uniform vec2 uSunUv;
      uniform float uSunVis;
      uniform vec3 uSunColor;
      uniform float uAspect;
      uniform float uRealisticMode;
      uniform float uTime;
      varying vec2 vUv;

      // Blender / Saltline AgX Filmic Tone Mapping (outputs display-ready sRGB!)
      const mat3 AGX_IN = mat3(
        0.842479062253094, 0.0423282422610123, 0.0423756549057051,
        0.0784335999999992, 0.878468636469772, 0.0784336,
        0.0792237451477643, 0.0791661274605434, 0.879142973793104
      );
      const mat3 AGX_OUT = mat3(
        1.19687900512017, -0.0528968517574562, -0.0529716355144438,
        -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
        -0.0990297440797205, -0.0989611768448433, 1.15107367264116
      );
      vec3 agxCurve(vec3 x) {
        vec3 x2 = x * x;
        vec3 x4 = x2 * x2;
        return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
      }
      vec3 agxToneMapSRGB(vec3 col) {
        col = max(col, vec3(0.0));
        col = AGX_IN * col;
        const float minEv = -12.47393;
        const float maxEv = 4.026069;
        col = clamp(log2(max(col, vec3(1e-6))), minEv, maxEv);
        col = (col - minEv) / (maxEv - minEv);
        col = agxCurve(col);
        col = AGX_OUT * col;
        col = clamp(col, 0.0, 1.0);
        col = pow(col, vec3(1.12));
        return col;
      }

      void main() {
        vec3 hdr = texture2D(tScene, vUv).rgb;
        vec3 bloom = texture2D(tBloom, vUv).rgb;
        vec3 col = hdr + bloom * uBloomStrength;

        // Volumetric Crepuscular Sunset God Rays + Atmospheric Lens Halo (anime mode only)
        if (uSunVis > 0.01 && uRealisticMode < 0.5) {
          vec2 d = vUv - uSunUv;
          d.x *= uAspect;
          float r = length(d);

          // 12-tap radial light scattering from bright sky gaps around silhouetted buildings!
          if (uGodRayStrength > 0.01) {
            vec2 deltaUv = (vUv - clamp(uSunUv, vec2(-0.35), vec2(1.35))) * (0.76 / 12.0);
            vec2 sampleUv = vUv;
            vec3 rays = vec3(0.0);
            float illumDecay = 1.0;
            for (int i = 0; i < 12; i++) {
              sampleUv -= deltaUv;
              vec3 s = texture2D(tBloom, clamp(sampleUv, vec2(0.002), vec2(0.998))).rgb;
              rays += s * illumDecay * 0.11;
              illumDecay *= 0.87;
            }
            float radialMask = exp(-r * 1.45);
            col += rays * uSunColor * uGodRayStrength * uSunVis * radialMask;
          }

          float halo = exp(-r * 3.8) * 0.24;
          float streak = exp(-abs(d.y) * 32.0) * exp(-abs(d.x) * 2.4) * 0.16;
          col += uSunColor * (halo + streak) * uSunVis;
        }

        // AgX Filmic Tone Mapping (display-ready sRGB)
        col = agxToneMapSRGB(col * uExposure);

        if (uRealisticMode > 0.5) {
          // Photographic Tokyo dusk street grade: cool twilight shadows, warm tungsten highlights,
          // ZERO magenta haze, plus restrained ISO micro-grain to remove sterile CG smoothness!
          col = max(col - vec3(0.008), vec3(0.0)) / 0.992;
          col = pow(col, vec3(1.06));
          float rLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          vec3 coolShad = vec3(0.91, 0.96, 1.06);
          vec3 natHigh  = vec3(1.04, 1.00, 0.95);
          col *= mix(coolShad, natHigh, smoothstep(0.08, 0.62, rLum));
          col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.05);

          // Ultra-fine luminance-weighted photographic sensor micro-grain (subtle in shadows/midtones)
          float gSeed = fract(sin(dot(gl_FragCoord.xy + fract(uTime * 0.37) * 97.0, vec2(12.9898, 78.233))) * 43758.5453);
          float grain = (gSeed - 0.5) * 0.022 * mix(1.0, 0.28, smoothstep(0.18, 0.82, rLum));
          col += vec3(grain);
        } else {
          // Makoto Shinkai anime color grading (for pure Web v1.0 benchmark)
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          vec3 shadowTint = vec3(0.92, 0.91, 1.07);
          vec3 highTint = vec3(1.06, 1.00, 0.94);
          col *= mix(shadowTint, highTint, smoothstep(0.14, 0.76, lum));

          float lum2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(lum2), col, 1.24);
        }

        // Soft filmic vignette
        vec2 q = vUv - 0.5;
        col *= 1.0 - dot(q, q) * 0.36;

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });

  const quadScene = new THREE.Scene();
  const quadMesh = new THREE.Mesh(quadGeo, brightMat);
  quadScene.add(quadMesh);

  let width = 64, height = 64;
  function setSize(w, h, dpr) {
    const rw = Math.max(64, Math.floor(w * dpr));
    const rh = Math.max(64, Math.floor(h * dpr));
    if (rw === width && rh === height) return;
    width = rw; height = rh;
    sceneRT.setSize(rw, rh);
    const bw = Math.max(64, Math.floor(rw * 0.35));
    const bh = Math.max(64, Math.floor(rh * 0.35));
    bloomA.setSize(bw, bh);
    bloomB.setSize(bw, bh);
    compMat.uniforms.uAspect.value = w / Math.max(1, h);
  }

  const sunWorld = new THREE.Vector3();
  const camDir = new THREE.Vector3();

  function render(scene, camera, sunDir, opts) {
    const { bloomEnabled, bloomStrength, godRayStrength = 0.32, exposure, sunColor, realisticMode = false, time = 0 } = opts;

    if (!bloomEnabled) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }

    // Pass 1: Render HDR Scene
    renderer.setRenderTarget(sceneRT);
    renderer.clear();
    renderer.render(scene, camera);

    // Pass 2: Extract HDR bright areas
    quadMesh.material = brightMat;
    brightMat.uniforms.tInput.value = sceneRT.texture;
    renderer.setRenderTarget(bloomA);
    renderer.render(quadScene, orthoCam);

    // Pass 3 & 4: Two separable Gaussian blur sweeps
    quadMesh.material = blurMat;
    const invW = 1 / bloomA.width;
    const invH = 1 / bloomA.height;
    for (let i = 0; i < 2; i++) {
      const spread = i === 0 ? 1.15 : 2.1;
      blurMat.uniforms.tInput.value = bloomA.texture;
      blurMat.uniforms.uDir.value.set(invW * spread, 0);
      renderer.setRenderTarget(bloomB);
      renderer.render(quadScene, orthoCam);

      blurMat.uniforms.tInput.value = bloomB.texture;
      blurMat.uniforms.uDir.value.set(0, invH * spread);
      renderer.setRenderTarget(bloomA);
      renderer.render(quadScene, orthoCam);
    }

    // Project sun direction to screen UV for God Rays & lens halo
    camera.getWorldDirection(camDir);
    const facingSun = camDir.dot(sunDir);
    if (facingSun > 0.12) {
      sunWorld.copy(camera.position).addScaledVector(sunDir, 300).project(camera);
      compMat.uniforms.uSunUv.value.set(sunWorld.x * 0.5 + 0.5, sunWorld.y * 0.5 + 0.5);
      compMat.uniforms.uSunVis.value = THREE.MathUtils.smoothstep(facingSun, 0.12, 0.72);
    } else {
      compMat.uniforms.uSunVis.value = 0;
    }

    // Pass 5: Composite + Volumetric God Rays + AgX Tone Mapping
    quadMesh.material = compMat;
    compMat.uniforms.tScene.value = sceneRT.texture;
    compMat.uniforms.tBloom.value = bloomA.texture;
    compMat.uniforms.uBloomStrength.value = bloomStrength;
    compMat.uniforms.uGodRayStrength.value = godRayStrength;
    compMat.uniforms.uExposure.value = exposure;
    compMat.uniforms.uSunColor.value.setHex(sunColor);
    compMat.uniforms.uRealisticMode.value = realisticMode ? 1.0 : 0.0;
    compMat.uniforms.uTime.value = time;

    renderer.setRenderTarget(null);
    renderer.render(quadScene, orthoCam);
  }

  return { setSize, render };
}

/* ---------- Real-Time Planar Reflection Pass (Saltline zb() style) ---------- */
export function createPlanarReflector(planeY = 0.045) {
  const reflCam = new THREE.PerspectiveCamera();
  const target = new THREE.WebGLRenderTarget(256, 256, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const biasMat = new THREE.Matrix4().set(
    0.5, 0, 0, 0.5,
    0, 0.5, 0, 0.5,
    0, 0, 0.5, 0.5,
    0, 0, 0, 1
  );
  const reflMatrix = new THREE.Matrix4();
  const camPos = new THREE.Vector3();
  const lookPos = new THREE.Vector3();
  const rotMat = new THREE.Matrix4();
  const clipPlane = new THREE.Plane();
  const clipVec = new THREE.Vector4();
  const qVec = new THREE.Vector4();
  const prevVis = [];

  function render(renderer, scene, mainCam, hideObjects, scale = 0.45) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(128, Math.round((size.x * scale) / 8) * 8);
    const h = Math.max(96, Math.round((size.y * scale) / 8) * 8);
    if (target.width !== w || target.height !== h) target.setSize(w, h);

    mainCam.updateMatrixWorld();
    camPos.setFromMatrixPosition(mainCam.matrixWorld);
    if (camPos.y <= planeY + 0.05) return false;

    rotMat.extractRotation(mainCam.matrixWorld);
    lookPos.set(0, 0, -1).applyMatrix4(rotMat).add(camPos);

    // Mirror camera position, look target, and up vector across y = planeY
    reflCam.position.set(camPos.x, 2 * planeY - camPos.y, camPos.z);
    reflCam.up.set(0, 1, 0).applyMatrix4(rotMat);
    reflCam.up.y = -reflCam.up.y;
    lookPos.y = 2 * planeY - lookPos.y;
    reflCam.lookAt(lookPos);
    reflCam.near = mainCam.near;
    reflCam.far = mainCam.far;
    reflCam.updateMatrixWorld(true);
    reflCam.matrixWorldInverse.copy(reflCam.matrixWorld).invert();
    reflCam.projectionMatrix.copy(mainCam.projectionMatrix);

    // Projection matrix used by wet road shader to sample reflection texture
    reflMatrix.copy(biasMat).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);

    // Oblique near-plane clipping (prevents geometry below y = planeY from appearing in puddle!)
    clipPlane.set(new THREE.Vector3(0, 1, 0), -planeY + 0.02);
    clipPlane.applyMatrix4(reflCam.matrixWorldInverse);
    clipVec.set(clipPlane.normal.x, clipPlane.normal.y, clipPlane.normal.z, clipPlane.constant);
    const pm = reflCam.projectionMatrix.elements;
    qVec.x = (Math.sign(clipVec.x) + pm[8]) / pm[0];
    qVec.y = (Math.sign(clipVec.y) + pm[9]) / pm[5];
    qVec.z = -1.0;
    qVec.w = (1.0 + pm[10]) / pm[14];
    clipVec.multiplyScalar(2.0 / clipVec.dot(qVec));
    pm[2] = clipVec.x;
    pm[6] = clipVec.y;
    pm[10] = clipVec.z + 1.0;
    pm[14] = clipVec.w;

    for (let i = 0; i < hideObjects.length; i++) {
      prevVis[i] = hideObjects[i].visible;
      hideObjects[i].visible = false;
    }

    const oldTarget = renderer.getRenderTarget();
    const oldShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    try {
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, reflCam);
    } finally {
      renderer.shadowMap.autoUpdate = oldShadow;
      renderer.setRenderTarget(oldTarget);
      for (let i = 0; i < hideObjects.length; i++) {
        hideObjects[i].visible = prevVis[i];
      }
    }
    return true;
  }

  return { target, reflMatrix, render };
}
