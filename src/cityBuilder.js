import * as THREE from 'three';
import { createGlowSpriteTexture, getSignMaterial } from './animeMaterials.js';

/* =========================================================
 *  v3 Procedural Anime Japanese City Builder
 *  - Multi-strip roads with aRoadEdge gutter AO + 3D concrete curbs
 *  - 3D balconies, striped awnings w/ struts, glowing lanterns
 *  - InstancedMesh street props (bikes, menu boards, planters, mirrors, shadows)
 *  - Animated strolling pedestrians casting long sunset shadows
 * ========================================================= */

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let s = seed | 0;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
}

function polyAreaSigned(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    a += x1 * z2 - x2 * z1;
  }
  return a * 0.5;
}

function ensureCCW(poly) {
  return polyAreaSigned(poly) > 0 ? [...poly].reverse() : poly;
}

function polyCenterAndBounds(poly) {
  let cx = 0, cz = 0;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of poly) {
    cx += x; cz += z;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { cx: cx / poly.length, cz: cz / poly.length, w: maxX - minX, d: maxZ - minZ };
}

function setUniformRoadEdge(geo, val = 1.0) {
  const count = geo.attributes.position.count;
  const arr = new Float32Array(count).fill(val);
  geo.setAttribute('aRoadEdge', new THREE.BufferAttribute(arr, 1));
  return geo;
}

function createWallGeometry(poly, y0, height, uScale = 11.5, vScale = 13.0) {
  const pts = ensureCCW(poly);
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let vi = 0;

  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;

    const nx = -dz / len, nz = dx / len;
    const u1 = len / uScale;
    const v1 = height / vScale;

    positions.push(ax, y0, az, bx, y0, bz, bx, y0 + height, bz, ax, y0 + height, az);
    normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    uvs.push(0, 0, u1, 0, u1, v1, 0, v1);
    indices.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
    vi += 4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createRoofCapGeometry(poly, y) {
  const pts = ensureCCW(poly);
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1]);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  return setUniformRoadEdge(geo, 1.0);
}

function createGableRoof(poly, y, ridgeH, mat, outlineMat, outlinesGroup) {
  if (poly.length !== 4) return null;
  const pts = ensureCCW(poly);
  const d01 = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
  const d12 = Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]);
  const p = d01 >= d12 ? pts : [pts[1], pts[2], pts[3], pts[0]];

  const cx = (p[0][0] + p[1][0] + p[2][0] + p[3][0]) * 0.25;
  const cz = (p[0][1] + p[1][1] + p[2][1] + p[3][1]) * 0.25;
  const eave = p.map(([x, z]) => {
    const dx = x - cx, dz = z - cz;
    const len = Math.hypot(dx, dz) || 1;
    return [x + (dx / len) * 0.44, z + (dz / len) * 0.44];
  });

  const rA = [(eave[0][0] + eave[3][0]) * 0.5, y + ridgeH, (eave[0][1] + eave[3][1]) * 0.5];
  const rB = [(eave[1][0] + eave[2][0]) * 0.5, y + ridgeH, (eave[1][1] + eave[2][1]) * 0.5];
  const c0 = [eave[0][0], y - 0.08, eave[0][1]];
  const c1 = [eave[1][0], y - 0.08, eave[1][1]];
  const c2 = [eave[2][0], y - 0.08, eave[2][1]];
  const c3 = [eave[3][0], y - 0.08, eave[3][1]];

  const verts = [
    ...c0, ...c1, ...rB, ...c0, ...rB, ...rA,
    ...c2, ...c3, ...rA, ...c2, ...rA, ...rB,
    ...c3, ...c0, ...rA,
    ...c1, ...c2, ...rB,
  ];
  const uvs = [
    0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 0.5, 1,
    0, 0, 1, 0, 0.5, 1,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  outlinesGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 22), outlineMat));
  return mesh;
}

/* ---------- Subdivided Road Ribbon with aRoadEdge (0 at curb -> 1 at center) ---------- */
function buildRoadRibbon(points, width, y, mat) {
  const group = new THREE.Group();
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) continue;

    const extLen = len + width * 0.42;
    // 4 segments across width so vertex attribute aRoadEdge interpolates cleanly from 0 (curb) to 1 (center)
    const geo = new THREE.PlaneGeometry(extLen, width, 1, 4);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const edgeArr = new Float32Array(pos.count);
    for (let k = 0; k < pos.count; k++) {
      const u = uv.getX(k);
      const v = uv.getY(k); // 0..1 across width
      edgeArr[k] = 1.0 - Math.abs(v - 0.5) * 2.0; // 0 at outer curbs, 1 at center crown
      uv.setXY(k, u * (extLen / 5.5), v * (width / 5.5));
    }
    geo.setAttribute('aRoadEdge', new THREE.BufferAttribute(edgeArr, 1));

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((ax + bx) * 0.5, y, (az + bz) * 0.5);
    mesh.rotation.y = -Math.atan2(dz, dx);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/* ---------- InstancedMesh Batch Helper (with optional per-instance RGB tinting) ---------- */
function createInstancedBatch(geo, mat, matrices, castShadow = true, receiveShadow = false, colors = null) {
  if (!matrices.length) return null;
  const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
  inst.castShadow = castShadow;
  inst.receiveShadow = receiveShadow;
  for (let i = 0; i < matrices.length; i++) {
    inst.setMatrixAt(i, matrices[i]);
    if (colors && colors[i]) inst.setColorAt(i, colors[i]);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  return inst;
}

const _dummy = new THREE.Object3D();
const _up = new THREE.Vector3(0, 1, 0);
const _dirV = new THREE.Vector3();
const _quat = new THREE.Quaternion();

function pushMat(arr, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
  _dummy.position.set(x, y, z);
  _dummy.rotation.set(rx, ry, rz);
  _dummy.scale.set(sx, sy, sz);
  _dummy.updateMatrix();
  arr.push(_dummy.matrix.clone());
}

// Helper to orient a unit-height Y-up limb cylinder cleanly from point A to point B!
function pushLimb(arr, colArr, color, ax, ay, az, bx, by, bz, radius) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.05) return;
  _dirV.set(dx / len, dy / len, dz / len);
  _quat.setFromUnitVectors(_up, _dirV);
  _dummy.position.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
  _dummy.quaternion.copy(_quat);
  _dummy.scale.set(radius, len, radius);
  _dummy.updateMatrix();
  arr.push(_dummy.matrix.clone());
  if (colArr) colArr.push(color);
}

/* ---------- Stylized Anime Pedestrian Builder ---------- */
const COAT_COLORS = [0x2b364f, 0x7a4448, 0x3f4e45, 0x9c7f66, 0x353142, 0xb88c6c, 0x4b5d7a];
function createPedestrian(seed, skinMat, darkMat, vinylMat) {
  const g = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({
    color: COAT_COLORS[seed % COAT_COLORS.length],
    roughness: 0.82,
  });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x221b26, roughness: 0.7 });

  const legGeo = new THREE.CylinderGeometry(0.062, 0.052, 0.72, 6);
  legGeo.translate(0, -0.36, 0);
  const legL = new THREE.Mesh(legGeo, darkMat);
  legL.position.set(-0.085, 0.74, 0);
  legL.castShadow = true;
  const legR = new THREE.Mesh(legGeo, darkMat);
  legR.position.set(0.085, 0.74, 0);
  legR.castShadow = true;

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.205, 0.72, 8), coatMat);
  torso.position.y = 1.06;
  torso.castShadow = true;

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.122, 8, 8), skinMat);
  head.position.y = 1.54;
  head.castShadow = true;
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
  hair.position.set(0, 1.56, -0.01);

  if (seed % 4 === 0) {
    // Iconic Shimokitazawa indie band guitar gig bag on back!
    const gig = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.88, 0.10), darkMat);
    gig.position.set(0.03, 1.24, -0.20);
    gig.rotation.z = -0.22;
    gig.castShadow = true;
    g.add(gig);
  } else if (seed % 5 === 0) {
    // Post-rain folded clear vinyl umbrella (ビニール傘) held in hand
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.72, 5), darkMat);
    shaft.position.set(0.22, 0.66, 0.08);
    shaft.rotation.x = 0.25;
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.52, 7), vinylMat);
    canopy.position.set(0.22, 0.56, 0.11);
    canopy.rotation.x = Math.PI + 0.25;
    g.add(shaft, canopy);
  } else {
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.24, 0.22), darkMat);
    bag.position.set(0.21, 0.92, 0.04);
    g.add(bag);
  }

  g.add(legL, legR, torso, head, hair);
  g.userData = { legL, legR };
  return g;
}

/* ---------- Crossed Anime Leaf Cluster Card Geometry (Upward-Biased Spherical Normals) ---------- */
function createLeafClusterGeometry() {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let vi = 0;

  // Two crossed vertical/tilted quads per leaf cluster so canopy looks lush from every angle!
  const cards = [
    { ry: 0, tilt: 0.18 },
    { ry: Math.PI * 0.5, tilt: -0.18 },
  ];
  for (const { ry, tilt } of cards) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    const corners = [
      [-0.75, -0.68, 0, 0, 0],
      [ 0.75, -0.68, 0, 1, 0],
      [ 0.75,  0.75, 0, 1, 1],
      [-0.75,  0.75, 0, 0, 1],
    ];
    for (const [lx, ly, lz, u, v] of corners) {
      const ty = ly * ct - lz * st;
      const tz = ly * st + lz * ct;
      const x = lx * c - tz * s;
      const z = lx * s + tz * c;
      positions.push(x, ty, z);
      // Smooth outward-upward spherical normal (anime Normal Transfer trick!)
      const nl = Math.hypot(x, ty + 0.65, z) || 1;
      normals.push(x / nl, (ty + 0.65) / nl, z / nl);
      uvs.push(u, v);
    }
    indices.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
    vi += 4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/* ---------- Main City Builder ---------- */
export function buildCityScene(data, libs, mood) {
  const root = new THREE.Group();
  const roadsGroup = new THREE.Group(); // Hidden during planar reflection pass
  const outlinesGroup = new THREE.Group();
  const polesGroup = new THREE.Group();
  const propsGroup = new THREE.Group();
  const lampSprites = [];
  const trainDrivers = [];
  const walkers = [];

  root.add(roadsGroup, outlinesGroup, polesGroup, propsGroup);

  // 1. Ground plane (paving grid sidewalk with wet sheen!)
  const groundGeo = setUniformRoadEdge(new THREE.CircleGeometry(360, 48).rotateX(-Math.PI / 2), 1.0);
  const ground = new THREE.Mesh(groundGeo, libs.groundMat);
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  roadsGroup.add(ground);

  // 2. Plazas
  for (const plaza of data.plazas || []) {
    if (!plaza.polygon || plaza.polygon.length < 3) continue;
    const pMesh = new THREE.Mesh(createRoofCapGeometry(plaza.polygon, 0.032), libs.promenadeMat);
    pMesh.receiveShadow = true;
    roadsGroup.add(pMesh);
  }

  // Instance transform accumulators (keeps draw calls super low on mobile!)
  const matPoles = [];
  const matArms = [];
  const matTrans = [];
  const matLampPosts = [];
  const matLampBulbs = [];
  const matGuardrails = [];
  const matACUnits = [];
  const matTanks = [];
  const matTrunks = [];
  const colTrunks = [];
  const matBroadLeaves = [];
  const colBroadLeaves = [];
  const matFineLeaves = [];
  const colFineLeaves = [];
  const matContactShadows = [];
  const matCurbs = [];
  const matPots = [];
  const matMenuBoards = [];
  const matLanternRed = [];
  const matLanternWarm = [];
  const matBikeWheels = [];
  const matBikeFrames = [];
  const matMirrors = [];
  const matMirrorPosts = [];
  const matStruts = [];
  const matBalconySlabs = [];
  const matBalconyRails = [];

  // 3. Roads + Raised 3D Curbs + Crosswalks + Utility Poles + Street Lamps + Traffic Mirrors
  const dashMat = new THREE.MeshStandardMaterial({ color: 0xe6dac4, roughness: 0.78, metalness: 0.0 });
  const glowTex = createGlowSpriteTexture();

  for (const road of data.roads || []) {
    const pts = road.points;
    if (!pts || pts.length < 2) continue;
    const mat =
      road.kind === 'promenade'
        ? libs.promenadeMat
        : road.kind === 'shopping'
          ? libs.shoppingRoadMat
          : libs.roadMat;
    const y = road.kind === 'promenade' ? 0.048 : road.kind === 'shopping' ? 0.044 : 0.040;
    roadsGroup.add(buildRoadRibbon(pts, road.width, y, mat));

    const poleCoords = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 2) continue;
      const ang = Math.atan2(dz, dx);
      const tx = dx / len, tz = dz / len;
      const nx = -tz, nz = tx;

      // Raised 3D Concrete Curb Stones (縁石) framing road edges cleanly!
      if (road.kind !== 'promenade' && len > 6) {
        for (const side of [-1, 1]) {
          const cx = (ax + bx) * 0.5 + nx * side * (road.width * 0.5 + 0.12);
          const cz = (az + bz) * 0.5 + nz * side * (road.width * 0.5 + 0.12);
          pushMat(matCurbs, cx, 0.07, cz, -ang, len - 1.2, 1.0, 1.0);
        }
      }

      // White road edge markings
      if (road.kind === 'main' || road.kind === 'street') {
        for (const side of [-1, 1]) {
          const lineGeo = new THREE.PlaneGeometry(len, 0.13);
          lineGeo.rotateX(-Math.PI / 2);
          const line = new THREE.Mesh(lineGeo, dashMat);
          line.position.set((ax + bx) * 0.5 + nx * side * (road.width * 0.43), y + 0.011, (az + bz) * 0.5 + nz * side * (road.width * 0.43));
          line.rotation.y = -ang;
          roadsGroup.add(line);
        }
      }

      // Worn matte crosswalk stripes (breaks up wet road reflection naturally!)
      if ((road.kind === 'main' || road.kind === 'shopping') && len > 18) {
        const cx = ax + tx * 4.5, cz = az + tz * 4.5;
        const stripes = Math.max(3, Math.floor(road.width / 1.05));
        for (let k = 0; k < stripes; k++) {
          const off = (k - (stripes - 1) * 0.5) * 0.95;
          const sg = new THREE.PlaneGeometry(2.3, 0.46);
          sg.rotateX(-Math.PI / 2);
          const sm = new THREE.Mesh(sg, dashMat);
          sm.position.set(cx + nx * off, y + 0.013, cz + nz * off);
          sm.rotation.y = -ang;
          roadsGroup.add(sm);
        }
      }

      // Corner Japanese Convex Traffic Mirror (カーブミラー)
      if ((road.kind === 'shopping' || road.kind === 'alley') && i === 0 && len > 14) {
        const mx = ax + tx * 6.5 + nx * (road.width * 0.5 + 0.35);
        const mz = az + tz * 6.5 + nz * (road.width * 0.5 + 0.35);
        if (Math.abs(mx) < 115 && Math.abs(mz) < 115) {
          pushMat(matMirrorPosts, mx, 1.55, mz);
          pushMat(matMirrors, mx - nx * 0.18, 2.95, mz - nz * 0.18, -ang + Math.PI * 0.35);
        }
      }

      // Japanese white steel pedestrian guardrails along main avenues
      if (road.kind === 'main' && len > 14) {
        for (const side of [-1, 1]) {
          for (let s = 10; s < len - 10; s += 16) {
            const gx = ax + tx * s + nx * side * (road.width * 0.52);
            const gz = az + tz * s + nz * side * (road.width * 0.52);
            if (Math.abs(gx) < 120 && Math.abs(gz) < 120) pushMat(matGuardrails, gx, 0.58, gz, -ang);
          }
        }
      }

      // Utility poles & drooping power lines
      if (road.kind !== 'promenade') {
        const spacing = road.kind === 'alley' ? 22 : 25;
        const side = hashStr(road.id) % 2 === 0 ? 1 : -1;
        const offset = road.width * 0.5 + 0.46;
        for (let s = 6; s < len - 4; s += spacing) {
          const px = ax + tx * s + nx * side * offset;
          const pz = az + tz * s + nz * side * offset;
          if (Math.abs(px) > 125 || Math.abs(pz) > 125) continue;

          pushMat(matPoles, px, 3.85, pz);
          pushMat(matContactShadows, px, 0.055, pz, 0, 0.75, 1, 0.75);
          pushMat(matArms, px, 6.95, pz, -ang + Math.PI * 0.5);
          pushMat(matArms, px, 6.25, pz, -ang + Math.PI * 0.5);
          if (Math.floor(s / spacing) % 2 === 0) {
            pushMat(matTrans, px + nx * side * 0.3, 5.55, pz + nz * side * 0.3);
          }
          poleCoords.push({ x: px, z: pz, nx: nx * side, nz: nz * side });

          if (Math.floor(s / spacing) % 2 === 0) {
            const lx = px - nx * side * 0.65;
            const lz = pz - nz * side * 0.65;
            pushMat(matLampBulbs, lx, 5.15, lz);
            const spMat = new THREE.SpriteMaterial({
              map: glowTex,
              color: 0xffc978,
              transparent: true,
              opacity: mood.lampGlow * 0.40,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            });
            const sprite = new THREE.Sprite(spMat);
            sprite.position.set(lx, 5.15, lz);
            sprite.scale.setScalar(2.6);
            propsGroup.add(sprite);
            lampSprites.push(sprite);
          }
        }
      } else {
        for (let s = 12; s < len - 8; s += 20) {
          const side = Math.floor(s / 20) % 2 === 0 ? 1 : -1;
          const px = ax + tx * s + nx * side * (road.width * 0.44);
          const pz = az + tz * s + nz * side * (road.width * 0.44);
          if (Math.abs(px) > 120 || Math.abs(pz) > 120) continue;
          pushMat(matLampPosts, px, 2.2, pz);
          pushMat(matLampBulbs, px, 4.45, pz);
          const spMat = new THREE.SpriteMaterial({
            map: glowTex,
            color: 0xffd185,
            transparent: true,
            opacity: mood.lampGlow * 0.46,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const sprite = new THREE.Sprite(spMat);
          sprite.position.set(px, 4.45, pz);
          sprite.scale.setScalar(3.0);
          propsGroup.add(sprite);
          lampSprites.push(sprite);
        }
      }
    }

    // Drooping catenary power lines
    for (let i = 0; i < poleCoords.length - 1; i++) {
      const a = poleCoords[i], b = poleCoords[i + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > 34 || dist < 4) continue;
      for (const [cy, off, sag] of [[6.95, -0.5, 0.65], [6.95, 0.5, 0.65], [6.25, 0.0, 0.85]]) {
        const pts3 = [];
        for (let k = 0; k <= 10; k++) {
          const t = k / 10;
          pts3.push(new THREE.Vector3(
            a.x + (b.x - a.x) * t + a.nx * off,
            cy - sag * 4 * t * (1 - t),
            a.z + (b.z - a.z) * t + a.nz * off
          ));
        }
        polesGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts3), libs.cableMat));
      }
    }
  }

  // 4. Warm local street-corner accent lights (soft golden light pools across damp streets!)
  const streetLights = [];
  for (const [lx, ly, lz] of [
    [-48, 4.8, 56],
    [-30, 4.8, 36],
    [-16, 5.2, 20],
    [19, 4.6, 30],
    [19, 4.6, 12],
    [4, 5.4, 14],
  ]) {
    const pl = new THREE.PointLight(0xffb45c, 20, 26, 1.85);
    pl.position.set(lx, ly, lz);
    propsGroup.add(pl);
    streetLights.push(pl);
  }

  // 5. Animated Strolling Anime Pedestrians (16 people along shopping streets & promenade!)
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf2cfb6, roughness: 0.75 });
  const walkRoads = (data.roads || []).filter((r) => r.kind === 'shopping' || r.kind === 'promenade' || r.id === 'r_alley_2');
  let pedSeed = 1;
  for (const r of walkRoads) {
    if (!r.points || r.points.length < 2) continue;
    const curve = new THREE.CatmullRomCurve3(r.points.map(([x, z]) => new THREE.Vector3(x, 0.05, z)));
    const count = r.kind === 'shopping' ? 4 : r.kind === 'promenade' ? 4 : 2;
    for (let i = 0; i < count; i++) {
      const ped = createPedestrian(pedSeed++, skinMat, libs.darkMetalMat, libs.vinylUmbrellaMat);
      // Soft contact shadow under pedestrian
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2), libs.contactShadowMat);
      sh.position.y = 0.02;
      ped.add(sh);
      propsGroup.add(ped);
      walkers.push({
        group: ped,
        curve,
        t: (i + 0.35) / count,
        dir: i % 2 === 0 ? 1 : -1,
        speed: 0.0085 + (pedSeed % 4) * 0.0018,
        lateral: (i % 2 === 0 ? 1 : -1) * (r.width * 0.28),
        phase: pedSeed * 1.7,
      });
    }
  }

  // 6. Elevated Keio Inokashira Viaduct + Animated Commuter Train
  for (const rail of data.railways || []) {
    if (!rail.points || rail.points.length < 2) continue;
    const h = rail.height || 6.4;
    const w = rail.width || 7.6;
    const curve = new THREE.CatmullRomCurve3(rail.points.map(([x, z]) => new THREE.Vector3(x, h, z)));
    const totalLen = curve.getLength();

    for (let i = 0; i < rail.points.length - 1; i++) {
      const [ax, az] = rail.points[i];
      const [bx, bz] = rail.points[i + 1];
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      const ang = Math.atan2(dz, dx);
      const cx = (ax + bx) * 0.5, cz = (az + bz) * 0.5;
      const nx = -dz / len, nz = dx / len;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(len + 0.6, 0.95, w), libs.concreteMat);
      deck.position.set(cx, h - 0.45, cz);
      deck.rotation.y = -ang;
      deck.castShadow = true;
      deck.receiveShadow = true;
      root.add(deck);

      for (const s of [-1, 1]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(len + 0.6, 1.05, 0.34), libs.concreteMat);
        bar.position.set(cx + nx * s * (w * 0.48), h + 0.45, cz + nz * s * (w * 0.48));
        bar.rotation.y = -ang;
        bar.castShadow = true;
        root.add(bar);
      }
      for (const off of [-2.0, -1.0, 1.0, 2.0]) {
        const railMesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, 0.12), libs.darkMetalMat);
        railMesh.position.set(cx + nx * off, h + 0.08, cz + nz * off);
        railMesh.rotation.y = -ang;
        root.add(railMesh);
      }
    }

    if (rail.elevated) {
      const steps = Math.floor(totalLen / 20);
      const pierGeo = new THREE.BoxGeometry(1.15, h - 0.8, 1.15);
      const gantryPostGeo = new THREE.BoxGeometry(0.24, 4.8, 0.24);
      const gantryBeamGeo = new THREE.BoxGeometry(0.24, 0.26, w + 0.5);
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const pos = curve.getPointAt(t);
        const tan = curve.getTangentAt(t);
        const ang = Math.atan2(tan.z, tan.x);
        const nx = -tan.z, nz = tan.x;
        if (Math.abs(pos.x) > 16) {
          for (const s of [-1, 1]) {
            const pier = new THREE.Mesh(pierGeo, libs.concreteMat);
            pier.position.set(pos.x + nx * s * 2.5, (h - 0.8) * 0.5, pos.z + nz * s * 2.5);
            pier.rotation.y = -ang;
            pier.castShadow = true;
            pier.receiveShadow = true;
            root.add(pier);
          }
        }
        const gantry = new THREE.Group();
        gantry.position.set(pos.x, h, pos.z);
        gantry.rotation.y = -ang;
        for (const s of [-1, 1]) {
          const gp = new THREE.Mesh(gantryPostGeo, libs.darkMetalMat);
          gp.position.set(0, 2.4, s * (w * 0.48));
          gantry.add(gp);
        }
        const gb = new THREE.Mesh(gantryBeamGeo, libs.darkMetalMat);
        gb.position.set(0, 4.7, 0);
        gantry.add(gb);
        root.add(gantry);
      }
    }

    const trainGroup = new THREE.Group();
    const carBodyMat = new THREE.MeshStandardMaterial({ color: 0xded9d2, roughness: 0.28, metalness: 0.62 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0x2f877f, roughness: 0.35, metalness: 0.25 });
    const trainWinMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.85, 1.05), toneMapped: false });
    const headLightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 3.2, 2.2), toneMapped: false });

    for (let c = -1; c <= 1; c++) {
      const car = new THREE.Group();
      car.position.x = c * 11.4;
      const body = new THREE.Mesh(new THREE.BoxGeometry(10.6, 2.65, 2.55), carBodyMat);
      body.position.y = 1.65;
      body.castShadow = true;
      car.add(body);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(10.64, 0.34, 2.58), stripeMat);
      stripe.position.y = 1.15;
      car.add(stripe);
      for (let wIdx = -3; wIdx <= 3; wIdx++) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.86, 2.6), trainWinMat);
        win.position.set(wIdx * 1.38, 1.95, 0);
        car.add(win);
      }
      const ac = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.36, 1.4), libs.concreteMat);
      ac.position.y = 3.1;
      car.add(ac);
      if (c === 1) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 1.4), headLightMat);
        hl.position.set(5.32, 1.2, 0);
        car.add(hl);
      }
      trainGroup.add(car);
    }
    root.add(trainGroup);
    trainDrivers.push({ group: trainGroup, curve, offset: 0.42, speed: 0.042 });
  }

  // 7. Buildings (Core PBR + 3D Balconies + Striped Awnings w/ Struts + Noren + Lanterns + Colliders)
  const vendBodyGeo = new THREE.BoxGeometry(1.05, 1.85, 0.72);
  const vendMats = [libs.concreteMat, libs.concreteMat, libs.concreteMat, libs.concreteMat, libs.vendEmisMat, libs.concreteMat];
  const norenGeo = new THREE.PlaneGeometry(1.75, 0.72, 1, 4);
  const kawaraList = [libs.roofs.kawaraBlue, libs.roofs.kawaraRed, libs.roofs.kawaraDark];
  const colliders = [];
  let vendingPlaced = 0;

  for (const b of data.buildings || []) {
    if (!b.polygon || b.polygon.length < 3) continue;
    const rng = makeRng(hashStr(b.id));
    const h = b.height || 9.0;

    if (b.zone === 'skyline') {
      root.add(
        new THREE.Mesh(createWallGeometry(b.polygon, 0, h, 20, 20), libs.skylineMat),
        new THREE.Mesh(createRoofCapGeometry(b.polygon, h), libs.skylineMat)
      );
      continue;
    }

    // Store 2D polygon + AABB collider for smooth walk-mode wall sliding (防穿墙)
    {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [px, pz] of b.polygon) {
        if (px < minX) minX = px; if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
      }
      colliders.push({ poly: ensureCCW(b.polygon), minX, maxX, minZ, maxZ });
    }

    const hasShop = Boolean(b.shop) && h > 4.5;
    const shopH = hasShop ? Math.min(3.35, h * 0.45) : 0;
    const upperH = h - shopH;

    if (hasShop) {
      const sfMesh = new THREE.Mesh(createWallGeometry(b.polygon, 0, shopH, 6.2, shopH), libs.shopfrontMat);
      sfMesh.castShadow = true;
      sfMesh.receiveShadow = true;
      root.add(sfMesh);
    }

    const facadeMat = libs.facades[b.style] || libs.facades.cream_tile;
    const wallMesh = new THREE.Mesh(createWallGeometry(b.polygon, shopH, upperH, 11.2, 12.8), facadeMat);
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    root.add(wallMesh);

    outlinesGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(createWallGeometry(b.polygon, 0, h, 10, 10), 28), libs.outlineMat));

    const { cx, cz, w, d } = polyCenterAndBounds(b.polygon);
    const pts = ensureCCW(b.polygon);

    if (b.roof === 'gable' && b.polygon.length === 4) {
      const ridgeH = Math.min(2.6, Math.min(w, d) * 0.28);
      const gable = createGableRoof(b.polygon, h, ridgeH, kawaraList[hashStr(b.id) % kawaraList.length], libs.outlineMat, outlinesGroup);
      if (gable) root.add(gable);
    } else {
      const capMesh = new THREE.Mesh(createRoofCapGeometry(b.polygon, h), libs.roofs.flat);
      capMesh.receiveShadow = true;
      root.add(capMesh);

      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[(i + 1) % pts.length];
        const segL = Math.hypot(bx - ax, bz - az);
        if (segL < 0.5) continue;
        const pMesh = new THREE.Mesh(new THREE.BoxGeometry(segL, 0.58, 0.28), libs.concreteMat);
        pMesh.position.set((ax + bx) * 0.5, h + 0.29, (az + bz) * 0.5);
        pMesh.rotation.y = -Math.atan2(bz - az, bx - ax);
        pMesh.castShadow = true;
        root.add(pMesh);
      }

      if (h >= 8.5 && w > 5 && d > 5) {
        if (rng() < 0.65) {
          const pent = new THREE.Mesh(new THREE.BoxGeometry(Math.min(3.2, w * 0.36), 1.9, Math.min(2.8, d * 0.36)), libs.concreteMat);
          pent.position.set(cx + (rng() - 0.5) * w * 0.2, h + 0.95, cz + (rng() - 0.5) * d * 0.2);
          pent.castShadow = true;
          root.add(pent);
        }
        if (rng() < 0.55) {
          pushMat(matTanks, cx + (rng() - 0.5) * w * 0.28, h + 1.15, cz + (rng() - 0.5) * d * 0.28);
        }
      }
    }

    // Street-facing 3D relief & storytelling props
    let bestEdge = 0, bestScore = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[(i + 1) % pts.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 2.2) continue;
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      const score = b.facing ? nx * Math.cos(b.facing) + nz * Math.sin(b.facing) : len;
      if (score > bestScore) { bestScore = score; bestEdge = i; }
    }

    const [eax, eaz] = pts[bestEdge];
    const [ebx, ebz] = pts[(bestEdge + 1) % pts.length];
    const eLen = Math.hypot(ebx - eax, ebz - eaz);
    if (eLen >= 3.0) {
      const eAng = Math.atan2(ebz - eaz, ebx - eax);
      const tx = (ebx - eax) / eLen, tz = (ebz - eaz) / eLen;
      const nx = -tz, nz = tx;
      const mx = (eax + ebx) * 0.5, mz = (eaz + ebz) * 0.5;

      // 3D Concrete cornice belt above 1F shopfront
      if (hasShop) {
        const belt = new THREE.Mesh(new THREE.BoxGeometry(eLen + 0.14, 0.28, 0.38), libs.concreteMat);
        belt.position.set(mx + nx * 0.16, shopH + 0.04, mz + nz * 0.16);
        belt.rotation.y = -eAng;
        belt.castShadow = true;
        root.add(belt);
      }

      // Physical protruding 3D Balconies on 2F/3F (casts real sunset shadows!)
      if (!b.landmark && h >= 7.2 && eLen >= 4.5 && rng() < 0.58) {
        const balW = Math.min(eLen * 0.68, 5.4);
        const floors = h >= 10.6 ? [shopH + 3.2, shopH + 6.4] : [shopH + 3.2];
        for (const by of floors) {
          if (by > h - 2.0) continue;
          pushMat(matBalconySlabs, mx + nx * 0.45, by, mz + nz * 0.45, -eAng, balW, 1.0, 1.0);
          pushMat(matBalconyRails, mx + nx * 0.86, by + 0.55, mz + nz * 0.86, -eAng, balW, 1.0, 1.0);
        }
      }

      // Striped Weathered Canvas Awning + Diagonal Dark-Metal Support Struts!
      if (hasShop && !b.landmark) {
        const awW = Math.min(eLen * 0.78, 7.2);
        const awning = new THREE.Mesh(new THREE.BoxGeometry(awW, 0.16, 1.24), libs.awningMats[hashStr(b.id) % libs.awningMats.length]);
        awning.position.set(mx + nx * 0.60, shopH - 0.14, mz + nz * 0.60);
        awning.rotation.y = -eAng;
        awning.rotation.x = 0.28;
        awning.castShadow = true;
        propsGroup.add(awning);

        // Two diagonal metal support rods tucked cleanly underneath awning from wall to front rim
        for (const s of [-0.42, 0.42]) {
          const sx = mx + tx * (awW * s) + nx * 0.48;
          const sz = mz + tz * (awW * s) + nz * 0.48;
          _dummy.position.set(sx, shopH - 0.64, sz);
          _dummy.rotation.order = 'YXZ';
          _dummy.rotation.set(0.72, -eAng, 0);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          matStruts.push(_dummy.matrix.clone());
          _dummy.rotation.order = 'XYZ';
        }

        // Hanging warm glowing Izakaya Paper Lanterns (提灯) under select awnings!
        if (rng() < 0.48) {
          const isRed = rng() < 0.55;
          const arr = isRed ? matLanternRed : matLanternWarm;
          for (const off of [-0.9, 0.9]) {
            pushMat(arr, mx + tx * off + nx * 0.85, shopH - 0.65, mz + tz * off + nz * 0.85);
          }
        }

        // Swaying Japanese fabric Noren curtain (のれん) above shop entrance!
        if (eLen >= 4.2 && rng() < 0.34) {
          const noren = new THREE.Mesh(norenGeo, libs.norenMats[hashStr(b.id) % libs.norenMats.length]);
          noren.position.set(mx + tx * (eLen * 0.14) + nx * 0.22, shopH - 0.92, mz + tz * (eLen * 0.14) + nz * 0.22);
          noren.rotation.y = -eAng;
          propsGroup.add(noren);
        }
      }

      // Glowing Japanese signboard
      if (b.sign && eLen >= 3.8 && (b.landmark || rng() < 0.78)) {
        const vertical = !b.landmark && h >= 6.2 && rng() < 0.72;
        const signMat = getSignMaterial(b.sign, vertical, hashStr(b.id), mood);
        const signW = vertical ? 0.78 : Math.min(3.8, eLen * 0.62);
        const signH = vertical ? Math.min(3.4, h * 0.45) : 1.05;
        const sMesh = new THREE.Mesh(
          new THREE.BoxGeometry(signW, signH, 0.20),
          [libs.darkMetalMat, libs.darkMetalMat, libs.darkMetalMat, libs.darkMetalMat, signMat, signMat]
        );
        if (vertical) {
          const sideT = rng() < 0.5 ? 0.16 : 0.84;
          const sx = eax + (ebx - eax) * sideT + nx * 0.72;
          const sz = eaz + (ebz - eaz) * sideT + nz * 0.72;
          sMesh.position.set(sx, Math.min(h - 1.4, shopH + signH * 0.52 + 0.35), sz);
          sMesh.rotation.y = -eAng + Math.PI * 0.5;
        } else {
          sMesh.position.set(mx + nx * 0.28, b.landmark ? h - 1.4 : shopH + 0.82, mz + nz * 0.28);
          sMesh.rotation.y = -eAng;
        }
        sMesh.castShadow = true;
        propsGroup.add(sMesh);
      }

      if (!b.landmark && h > 5.5 && rng() < 0.65) {
        pushMat(matACUnits, mx + nx * 0.24, shopH + 1.25, mz + nz * 0.24, -eAng);
      }

      // Grounded Street Storytelling Props along sidewalk edge of storefront!
      if (hasShop && !b.landmark) {
        // 1. Vending Machine + contact shadow
        if (vendingPlaced < 26 && rng() < 0.22) {
          const vx = eax + (ebx - eax) * 0.14 + nx * 0.48;
          const vz = eaz + (ebz - eaz) * 0.14 + nz * 0.48;
          const vm = new THREE.Mesh(vendBodyGeo, vendMats);
          vm.position.set(vx, 0.93, vz);
          vm.rotation.y = -eAng;
          vm.castShadow = true;
          propsGroup.add(vm);
          pushMat(matContactShadows, vx, 0.052, vz, 0, 1.5, 1, 1.3);
          vendingPlaced++;
        }

        // 2. Wooden A-Frame Café Menu Board (立て看板)
        if (rng() < 0.38) {
          const kx = eax + (ebx - eax) * 0.78 + nx * 0.68;
          const kz = eaz + (ebz - eaz) * 0.78 + nz * 0.68;
          pushMat(matMenuBoards, kx, 0.48, kz, -eAng + (rng() - 0.5) * 0.45);
          pushMat(matContactShadows, kx, 0.052, kz, 0, 0.85, 1, 0.85);
        }

        // 3. Organic Varied Potted Street Planter (鉢植え — varied pot size + 2~4 airy leaf tufts!)
        if (rng() < 0.48) {
          const px = eax + (ebx - eax) * 0.32 + nx * 0.48;
          const pz = eaz + (ebz - eaz) * 0.32 + nz * 0.48;
          const potScaleW = 0.8 + rng() * 0.5;
          const potScaleH = 0.75 + rng() * 0.65;
          pushMat(matPots, px, 0.23 * potScaleH, pz, 0, potScaleW, potScaleH, potScaleW);
          pushMat(matContactShadows, px, 0.052, pz, 0, 0.85 * potScaleW, 1, 0.85 * potScaleW);

          const isFine = rng() < 0.45;
          const lArr = isFine ? matFineLeaves : matBroadLeaves;
          const cArr = isFine ? colFineLeaves : colBroadLeaves;
          const tuftCount = 2 + Math.floor(rng() * 3);
          const baseHue = rng() < 0.25 ? 0.14 + rng() * 0.08 : 0.26 + rng() * 0.13; // mostly emerald/olive, occasional warm autumn bush
          for (let ti = 0; ti < tuftCount; ti++) {
            const ta = rng() * Math.PI * 2;
            const tr = rng() * 0.16;
            const ts = (0.34 + rng() * 0.24) * potScaleW;
            const ty = 0.44 * potScaleH + 0.18 + ti * 0.11;
            pushMat(lArr, px + Math.cos(ta) * tr, ty, pz + Math.sin(ta) * tr, rng() * Math.PI * 2, ts, ts * (0.9 + rng() * 0.35), ts);
            cArr.push(new THREE.Color().setHSL(baseHue + (rng() - 0.5) * 0.04, 0.42 + rng() * 0.16, 0.34 + rng() * 0.18));
          }
        }

        // 4. Parked Japanese Mamachari Bicycle (自転車)
        if (rng() < 0.28) {
          const bx = eax + (ebx - eax) * 0.56 + nx * 0.62;
          const bz = eaz + (ebz - eaz) * 0.56 + nz * 0.62;
          const bRot = -eAng + (rng() - 0.5) * 0.3;
          const cosR = Math.cos(bRot), sinR = Math.sin(bRot);
          pushMat(matBikeWheels, bx - cosR * 0.48, 0.32, bz + sinR * 0.48, bRot);
          pushMat(matBikeWheels, bx + cosR * 0.48, 0.32, bz - sinR * 0.48, bRot);
          pushMat(matBikeFrames, bx, 0.66, bz, bRot);
          pushMat(matContactShadows, bx, 0.052, bz, bRot, 1.7, 1, 0.75);
        }
      }
    }
  }

  // 8. Procedural Multi-Species Japanese Street Trees (NO two trees alike!)
  //    Species 0: 榉树 (Zelkova umbrella canopy, deep forest green -> warm olive)
  //    Species 1: 银杏 / 秋枫 (Ginkgo / Maple, airy fineleaf, amber gold & autumn orange)
  //    Species 2: 常绿樟树 (Camphor, compact asymmetrical lush evergreen teal-green)
  //    Species 3: 株立ち (Multi-stem leaning courtyard tree with staggered tiered crowns)
  const TREE_SPECIES = [
    { name: 'zelkova',  fine: true,  hRange: [2.4, 3.6], spread: [1.3, 2.0], coreHSL: [0.30, 0.44, 0.26], tipHSL: [0.22, 0.52, 0.46], bark: 0x5c4a40 },
    { name: 'ginkgo',   fine: true,  hRange: [2.7, 4.1], spread: [1.0, 1.6], coreHSL: [0.11, 0.62, 0.38], tipHSL: [0.13, 0.78, 0.58], bark: 0x6b5c50 },
    { name: 'camphor',  fine: false, hRange: [1.9, 2.9], spread: [1.2, 1.8], coreHSL: [0.37, 0.48, 0.22], tipHSL: [0.31, 0.46, 0.38], bark: 0x4f3e36 },
    { name: 'maple',    fine: true,  hRange: [2.1, 3.2], spread: [1.1, 1.7], coreHSL: [0.05, 0.64, 0.32], tipHSL: [0.09, 0.76, 0.52], bark: 0x54423b },
  ];

  const leafSpots = [];
  for (let tIdx = 0; tIdx < (data.trees || []).length; tIdx++) {
    const t = data.trees[tIdx];
    const rngT = makeRng(hashStr(`${t.x}_${t.z}_${tIdx}`) ^ 0x9e3779b9);
    const s = (t.scale || 1.0) * (0.82 + rngT() * 0.44);

    // Weighted species distribution: mostly lush Zelkova & Evergreen Camphor, ~35% golden Ginkgo & warm Maple!
    const spPick = rngT();
    const sp = spPick < 0.36 ? TREE_SPECIES[0] : spPick < 0.64 ? TREE_SPECIES[2] : spPick < 0.86 ? TREE_SPECIES[1] : TREE_SPECIES[3];
    const multiStem = rngT() < 0.26;
    const barkCol = new THREE.Color(sp.bark).offsetHSL((rngT() - 0.5) * 0.03, 0, (rngT() - 0.5) * 0.08);

    const trunkH = (sp.hRange[0] + rngT() * (sp.hRange[1] - sp.hRange[0])) * s;
    const baseRad = (0.14 + rngT() * 0.07) * s;
    const leanX = (rngT() - 0.5) * 0.55 * s;
    const leanZ = (rngT() - 0.5) * 0.55 * s;

    pushMat(matContactShadows, t.x, 0.052, t.z, 0, (2.6 + rngT() * 1.4) * s, 1, (2.6 + rngT() * 1.4) * s);

    const lArr = sp.fine ? matFineLeaves : matBroadLeaves;
    const cArr = sp.fine ? colFineLeaves : colBroadLeaves;
    const branchTips = [];

    if (multiStem) {
      // Multi-stem Japanese courtyard tree (株立ち): 2~3 diverging slender trunks!
      const stems = rngT() < 0.5 ? 2 : 3;
      const a0 = rngT() * Math.PI * 2;
      for (let st = 0; st < stems; st++) {
        const a = a0 + (st / stems) * Math.PI * 2 + (rngT() - 0.5) * 0.6;
        const sh = trunkH * (0.72 + rngT() * 0.38);
        const reach = (0.55 + rngT() * 0.55) * s;
        const mx = t.x + Math.cos(a) * reach * 0.45;
        const mz = t.z + Math.sin(a) * reach * 0.45;
        const tx = t.x + Math.cos(a) * reach;
        const tz = t.z + Math.sin(a) * reach;
        pushLimb(matTrunks, colTrunks, barkCol, t.x, 0, t.z, mx, sh * 0.52, mz, baseRad * 0.68);
        pushLimb(matTrunks, colTrunks, barkCol, mx, sh * 0.50, mz, tx, sh, tz, baseRad * 0.44);
        branchTips.push({ x: tx, y: sh, z: tz, r: (0.85 + rngT() * 0.45) * s });
      }
    } else {
      // Natural two-segment organically curved trunk + 3~5 asymmetric spreading boughs
      const midX = t.x + leanX * 0.45;
      const midZ = t.z + leanZ * 0.45;
      const topX = t.x + leanX;
      const topZ = t.z + leanZ;
      pushLimb(matTrunks, colTrunks, barkCol, t.x, 0, t.z, midX, trunkH * 0.54, midZ, baseRad);
      pushLimb(matTrunks, colTrunks, barkCol, midX, trunkH * 0.50, midZ, topX, trunkH, topZ, baseRad * 0.68);
      branchTips.push({ x: topX, y: trunkH + 0.35 * s, z: topZ, r: (1.05 + rngT() * 0.42) * s });

      const bCount = 3 + Math.floor(rngT() * 3);
      const a0 = rngT() * Math.PI * 2;
      for (let bi = 0; bi < bCount; bi++) {
        const a = a0 + (bi / bCount) * Math.PI * 2 + (rngT() - 0.5) * 0.75;
        const startFrac = 0.56 + rngT() * 0.32;
        const sx = t.x + leanX * startFrac;
        const sy = trunkH * startFrac;
        const sz = t.z + leanZ * startFrac;
        const spread = (sp.spread[0] + rngT() * (sp.spread[1] - sp.spread[0])) * s;
        const ex = sx + Math.cos(a) * spread;
        const ey = sy + (0.55 + rngT() * 0.95) * s;
        const ez = sz + Math.sin(a) * spread;
        pushLimb(matTrunks, colTrunks, barkCol, sx, sy, sz, ex, ey, ez, baseRad * (0.42 + rngT() * 0.14));
        branchTips.push({ x: ex, y: ey, z: ez, r: (0.82 + rngT() * 0.45) * s });
      }
    }

    // Spawn organically jittered leaf clusters around every branch tip (asymmetrical & airy!)
    const hueJitter = (rngT() - 0.5) * 0.045;
    for (const tip of branchTips) {
      const subClusters = 3 + Math.floor(rngT() * 3);
      for (let ci = 0; ci < subClusters; ci++) {
        const a = rngT() * Math.PI * 2;
        const dist = ci === 0 ? 0.15 * tip.r : (0.35 + rngT() * 0.65) * tip.r;
        const dy = (rngT() - 0.35) * 0.85 * tip.r;
        const lx = tip.x + Math.cos(a) * dist;
        const ly = Math.max(1.5, tip.y + dy);
        const lz = tip.z + Math.sin(a) * dist;
        const scX = (0.72 + rngT() * 0.62) * tip.r;
        const scY = scX * (0.76 + rngT() * 0.42);
        const scZ = scX * (0.82 + rngT() * 0.36);

        pushMat(
          lArr,
          lx, ly, lz,
          rngT() * Math.PI * 2,
          scX, scY, scZ,
          (rngT() - 0.5) * 0.35,
          (rngT() - 0.5) * 0.35
        );

        // Height + outer position drives rich color gradation from deep shaded core to sunlit outer tips!
        const heightT = THREE.MathUtils.clamp((ly - trunkH * 0.65) / (trunkH * 0.75 + 0.5), 0, 1);
        const mixT = THREE.MathUtils.clamp(heightT * 0.7 + rngT() * 0.35, 0, 1);
        const hC = THREE.MathUtils.lerp(sp.coreHSL[0], sp.tipHSL[0], mixT) + hueJitter + (rngT() - 0.5) * 0.025;
        const sC = THREE.MathUtils.lerp(sp.coreHSL[1], sp.tipHSL[1], mixT) + (rngT() - 0.5) * 0.08;
        const lC = THREE.MathUtils.lerp(sp.coreHSL[2], sp.tipHSL[2], mixT) + (rngT() - 0.5) * 0.07;
        cArr.push(new THREE.Color().setHSL((hC + 1) % 1, THREE.MathUtils.clamp(sC, 0.2, 0.88), THREE.MathUtils.clamp(lC, 0.14, 0.68)));
      }
      if (sp.name === 'ginkgo' || sp.name === 'maple') {
        leafSpots.push({ x: tip.x, y: tip.y, z: tip.z, color: sp.name === 'maple' ? 0xe0683c : 0xf2c24e });
      }
    }
  }

  // Flush all InstancedMesh batches!
  const addBatch = (parent, mesh) => { if (mesh) parent.add(mesh); };
  addBatch(roadsGroup, createInstancedBatch(new THREE.BoxGeometry(1.0, 0.14, 0.26), libs.curbMat, matCurbs, false, true));
  addBatch(polesGroup, createInstancedBatch(new THREE.CylinderGeometry(0.11, 0.17, 7.7, 8), libs.poleMat, matPoles, true));
  addBatch(polesGroup, createInstancedBatch(new THREE.BoxGeometry(1.5, 0.1, 0.1), libs.darkMetalMat, matArms, false));
  addBatch(polesGroup, createInstancedBatch(new THREE.CylinderGeometry(0.24, 0.24, 0.65, 8), libs.poleMat, matTrans, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.CylinderGeometry(0.06, 0.08, 4.4, 6), libs.darkMetalMat, matLampPosts, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.SphereGeometry(0.16, 8, 8), libs.lampBulbMat, matLampBulbs, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.BoxGeometry(3.2, 0.18, 0.12), libs.concreteMat, matGuardrails, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.BoxGeometry(0.75, 0.55, 0.34), libs.concreteMat, matACUnits, true));
  addBatch(root, createInstancedBatch(new THREE.CylinderGeometry(0.65, 0.65, 1.45, 10), libs.roofs.kawaraBlue, matTanks, true));
  addBatch(root, createInstancedBatch(new THREE.BoxGeometry(1.0, 0.16, 0.92), libs.concreteMat, matBalconySlabs, true, true));
  addBatch(root, createInstancedBatch(new THREE.BoxGeometry(1.0, 0.92, 0.06), libs.darkMetalMat, matBalconyRails, true));
  addBatch(propsGroup, createInstancedBatch(new THREE.CylinderGeometry(0.022, 0.022, 1.05, 5), libs.darkMetalMat, matStruts, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.CylinderGeometry(0.22, 0.17, 0.46, 8), libs.potMat, matPots, true));
  addBatch(propsGroup, createInstancedBatch(new THREE.BoxGeometry(0.56, 0.92, 0.42), libs.woodMat, matMenuBoards, true));
  addBatch(propsGroup, createInstancedBatch(new THREE.SphereGeometry(0.18, 8, 8).scale(1, 1.45, 1), libs.lanternRedMat, matLanternRed, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.SphereGeometry(0.17, 8, 8).scale(1, 1.35, 1), libs.lanternWarmMat, matLanternWarm, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.TorusGeometry(0.28, 0.032, 6, 12), libs.darkMetalMat, matBikeWheels, true));
  addBatch(propsGroup, createInstancedBatch(new THREE.BoxGeometry(0.92, 0.07, 0.06), libs.bikeMats[0], matBikeFrames, true));
  addBatch(propsGroup, createInstancedBatch(new THREE.CylinderGeometry(0.045, 0.055, 3.1, 6), libs.concreteMat, matMirrorPosts, true));
  addBatch(propsGroup, createInstancedBatch(new THREE.CylinderGeometry(0.36, 0.36, 0.09, 12).rotateX(Math.PI * 0.5), libs.mirrorGlassMat, matMirrors, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.CylinderGeometry(0.75, 1.0, 1.0, 7), libs.trunkMat, matTrunks, true, false, colTrunks));
  const leafGeo = createLeafClusterGeometry();
  addBatch(propsGroup, createInstancedBatch(leafGeo, libs.foliageBroadMat, matBroadLeaves, true, true, colBroadLeaves));
  addBatch(propsGroup, createInstancedBatch(leafGeo, libs.foliageFineMat, matFineLeaves, true, true, colFineLeaves));
  addBatch(roadsGroup, createInstancedBatch(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), libs.contactShadowMat, matContactShadows, false, false));

  // 9. Gently Drifting Sunset Autumn Leaves fluttering from trees!
  const fallingLeaves = [];
  const flGeo = new THREE.PlaneGeometry(0.16, 0.09);
  const flMatGold = new THREE.MeshBasicMaterial({ color: 0xf5c85c, side: THREE.DoubleSide });
  const flMatRed = new THREE.MeshBasicMaterial({ color: 0xe37246, side: THREE.DoubleSide });
  for (let i = 0; i < 42; i++) {
    const sp = leafSpots.length ? leafSpots[i % leafSpots.length] : { x: (Math.random() - 0.5) * 90, y: 4.5, z: (Math.random() - 0.5) * 90, color: 0xf5c85c };
    const m = new THREE.Mesh(flGeo, sp.color === 0xe0683c ? flMatRed : flMatGold);
    const ox = sp.x + (Math.random() - 0.5) * 8;
    const oz = sp.z + (Math.random() - 0.5) * 8;
    const y0 = sp.y + Math.random() * 2.5;
    m.position.set(ox, 0.3 + Math.random() * y0, oz);
    propsGroup.add(m);
    fallingLeaves.push({ mesh: m, ox, oz, yTop: y0, phase: Math.random() * 6.28, speed: 0.45 + Math.random() * 0.45 });
  }

  // 10. Golden sunset dust motes
  const dustCount = 240;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 220;
    dustPos[i * 3 + 1] = 1.2 + Math.random() * 24;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 220;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xffd58a,
    size: 0.36,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  root.add(dust);

  // 11. Silhouetted sunset birds
  const birds = [];
  const birdMat = new THREE.MeshBasicMaterial({ color: 0x261629, side: THREE.DoubleSide });
  for (let i = 0; i < 6; i++) {
    const bird = new THREE.Group();
    const wingGeo = new THREE.PlaneGeometry(0.95, 0.28);
    wingGeo.translate(0.47, 0, 0);
    const leftW = new THREE.Mesh(wingGeo, birdMat);
    const rightW = new THREE.Mesh(wingGeo, birdMat);
    rightW.scale.x = -1;
    bird.add(leftW, rightW);
    bird.position.set(-120 + i * 28, 34 + (i % 3) * 6, -55 + (i % 4) * 18);
    root.add(bird);
    birds.push({ group: bird, leftW, rightW, phase: i * 1.1, speed: 5.5 + (i % 3) * 1.1 });
  }

  function update(dt, elapsed) {
    for (const td of trainDrivers) {
      td.offset = (td.offset + dt * td.speed) % 1.35;
      if (td.offset <= 1.0) {
        td.group.visible = true;
        const pos = td.curve.getPointAt(td.offset);
        const tan = td.curve.getTangentAt(td.offset);
        td.group.position.copy(pos);
        td.group.rotation.y = -Math.atan2(tan.z, tan.x);
      } else {
        td.group.visible = false;
      }
    }

    for (const w of walkers) {
      w.t += dt * w.speed * w.dir;
      if (w.t > 0.96) { w.t = 0.96; w.dir = -1; }
      else if (w.t < 0.04) { w.t = 0.04; w.dir = 1; }
      const pos = w.curve.getPointAt(w.t);
      const tan = w.curve.getTangentAt(w.t);
      const nx = -tan.z, nz = tan.x;
      w.group.position.set(pos.x + nx * w.lateral, 0.04, pos.z + nz * w.lateral);
      w.group.rotation.y = Math.atan2(tan.x * w.dir, tan.z * w.dir);
      const stride = Math.sin(elapsed * 5.2 + w.phase);
      w.group.userData.legL.rotation.x = stride * 0.42;
      w.group.userData.legR.rotation.x = -stride * 0.42;
      w.group.position.y = 0.04 + Math.abs(stride) * 0.04;
    }

    // Gently drifting autumn leaves
    for (const fl of fallingLeaves) {
      fl.mesh.position.y -= fl.speed * dt;
      if (fl.mesh.position.y < 0.12) {
        fl.mesh.position.set(fl.ox, fl.yTop, fl.oz);
      } else {
        fl.mesh.position.x += Math.sin(elapsed * 1.6 + fl.phase) * 0.65 * dt;
        fl.mesh.position.z += Math.cos(elapsed * 1.3 + fl.phase) * 0.45 * dt;
        fl.mesh.rotation.x += dt * 2.1;
        fl.mesh.rotation.y += dt * 1.7;
      }
    }

    dust.position.y = Math.sin(elapsed * 0.35) * 0.8;
    dust.position.x = Math.cos(elapsed * 0.2) * 1.2;
    for (const b of birds) {
      b.group.position.x += b.speed * dt;
      if (b.group.position.x > 160) b.group.position.x = -160;
      const flap = Math.sin(elapsed * 5.2 + b.phase) * 0.45;
      b.leftW.rotation.z = flap;
      b.rightW.rotation.z = -flap;
    }
  }

  function getTrainInfo(camPos) {
    if (!trainDrivers.length) return { dist: 999, visible: false };
    const td = trainDrivers[0];
    return { dist: td.group.position.distanceTo(camPos), visible: td.group.visible };
  }

  return {
    root,
    roadsGroup,
    outlinesGroup,
    polesGroup,
    propsGroup,
    lampSprites,
    streetLights,
    dustMat,
    colliders,
    update,
    getTrainInfo,
    stats: {
      core: (data.buildings || []).filter((b) => b.zone === 'core').length,
      skyline: (data.buildings || []).filter((b) => b.zone === 'skyline').length,
      roads: (data.roads || []).length,
    },
  };
}
