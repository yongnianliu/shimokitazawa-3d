import * as THREE from 'three';
import { createGlowSpriteTexture, getSignMaterial } from './animeMaterials.js';

/* =========================================================
 *  Procedural Anime Japanese City Builder (v2 — PBR + InstancedMesh)
 *  Consumes normalized district JSON (built-in or live OSM)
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
  return geo;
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

function buildRoadRibbon(points, width, y, mat) {
  const group = new THREE.Group();
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) continue;

    const geo = new THREE.PlaneGeometry(len + width * 0.42, width);
    geo.rotateX(-Math.PI / 2);
    // World-scale UVs so asphalt grain never stretches along long roads!
    const uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) {
      uv.setXY(k, uv.getX(k) * ((len + width * 0.42) / 6.0), uv.getY(k) * (width / 6.0));
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((ax + bx) * 0.5, y, (az + bz) * 0.5);
    mesh.rotation.y = -Math.atan2(dz, dx);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/* ---------- InstancedMesh Batch Helper (Saltline Technique #4) ---------- */
function createInstancedBatch(geo, mat, matrices, castShadow = true, receiveShadow = false) {
  if (!matrices.length) return null;
  const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
  inst.castShadow = castShadow;
  inst.receiveShadow = receiveShadow;
  for (let i = 0; i < matrices.length; i++) inst.setMatrixAt(i, matrices[i]);
  inst.instanceMatrix.needsUpdate = true;
  return inst;
}

const _dummy = new THREE.Object3D();
function pushMat(arr, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) {
  _dummy.position.set(x, y, z);
  _dummy.rotation.set(0, ry, 0);
  _dummy.scale.set(sx, sy, sz);
  _dummy.updateMatrix();
  arr.push(_dummy.matrix.clone());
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

  root.add(roadsGroup, outlinesGroup, polesGroup, propsGroup);

  // 1. Ground plane (paving grid sidewalk)
  const groundGeo = new THREE.CircleGeometry(360, 48);
  groundGeo.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, libs.groundMat);
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  roadsGroup.add(ground);

  // 2. Plazas
  for (const plaza of data.plazas || []) {
    if (!plaza.polygon || plaza.polygon.length < 3) continue;
    const pGeo = createRoofCapGeometry(plaza.polygon, 0.032);
    const pMesh = new THREE.Mesh(pGeo, libs.promenadeMat);
    pMesh.receiveShadow = true;
    roadsGroup.add(pMesh);
  }

  // Instance transform accumulators (batch hundreds of street objects into ~10 draw calls!)
  const matPoles = [];
  const matArms = [];
  const matTrans = [];
  const matLampPosts = [];
  const matLampBulbs = [];
  const matGuardrails = [];
  const matACUnits = [];
  const matTanks = [];
  const matTrunks = [];
  const matFoliageA = [];
  const matFoliageB = [];

  // 3. Roads + Crosswalks + Utility Poles + Guardrails + Street Lamps
  const dashMat = new THREE.MeshStandardMaterial({ color: 0xf2e4c9, roughness: 0.55, metalness: 0.02 });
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

      // White road edge markings
      if (road.kind === 'main' || road.kind === 'street') {
        for (const side of [-1, 1]) {
          const lineGeo = new THREE.PlaneGeometry(len, 0.14);
          lineGeo.rotateX(-Math.PI / 2);
          const line = new THREE.Mesh(lineGeo, dashMat);
          line.position.set((ax + bx) * 0.5 + nx * side * (road.width * 0.44), y + 0.01, (az + bz) * 0.5 + nz * side * (road.width * 0.44));
          line.rotation.y = -ang;
          roadsGroup.add(line);
        }
      }

      // Crosswalks near street ends
      if ((road.kind === 'main' || road.kind === 'shopping') && len > 18) {
        const cx = ax + tx * 4.5, cz = az + tz * 4.5;
        const stripes = Math.max(3, Math.floor(road.width / 1.05));
        for (let k = 0; k < stripes; k++) {
          const off = (k - (stripes - 1) * 0.5) * 0.95;
          const sg = new THREE.PlaneGeometry(2.3, 0.46);
          sg.rotateX(-Math.PI / 2);
          const sm = new THREE.Mesh(sg, dashMat);
          sm.position.set(cx + nx * off, y + 0.012, cz + nz * off);
          sm.rotation.y = -ang;
          roadsGroup.add(sm);
        }
      }

      // Iconic Japanese white steel pedestrian guardrails along main avenues
      if (road.kind === 'main' && len > 14) {
        for (const side of [-1, 1]) {
          for (let s = 10; s < len - 10; s += 16) {
            const gx = ax + tx * s + nx * side * (road.width * 0.52);
            const gz = az + tz * s + nz * side * (road.width * 0.52);
            if (Math.abs(gx) < 120 && Math.abs(gz) < 120) {
              pushMat(matGuardrails, gx, 0.55, gz, -ang);
            }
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
              opacity: mood.lampGlow * 0.42,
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
            opacity: mood.lampGlow * 0.48,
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

    // Drooping catenary power lines connecting consecutive poles
    for (let i = 0; i < poleCoords.length - 1; i++) {
      const a = poleCoords[i], b = poleCoords[i + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > 34 || dist < 4) continue;
      for (const [cy, off, sag] of [[6.95, -0.5, 0.65], [6.95, 0.5, 0.65], [6.25, 0.0, 0.85]]) {
        const segs = 10;
        const pts3 = [];
        for (let k = 0; k <= segs; k++) {
          const t = k / segs;
          const x = a.x + (b.x - a.x) * t + a.nx * off;
          const z = a.z + (b.z - a.z) * t + a.nz * off;
          const yC = cy - sag * 4 * t * (1 - t);
          pts3.push(new THREE.Vector3(x, yC, z));
        }
        polesGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts3), libs.cableMat));
      }
    }
  }

  // 4. Warm local street-corner accent lights (reflect beautifully in wet road puddles!)
  const streetLights = [];
  for (const [lx, ly, lz] of [
    [-46, 5.2, 54],
    [-26, 5.2, 32],
    [19, 4.8, 30],
    [2, 5.5, 14],
  ]) {
    const pl = new THREE.PointLight(0xffb45c, 22, 28, 1.8);
    pl.position.set(lx, ly, lz);
    propsGroup.add(pl);
    streetLights.push(pl);
  }

  // 5. Elevated Keio Inokashira Viaduct + Animated Commuter Train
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

      const deckGeo = new THREE.BoxGeometry(len + 0.6, 0.95, w);
      const deck = new THREE.Mesh(deckGeo, libs.concreteMat);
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

    // Animated 3-car Japanese Commuter Train (metallic brushed steel + HDR warm glowing windows!)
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

  // 6. Buildings (Core PBR + 3D Relief + Outer Skyline)
  const vendBodyGeo = new THREE.BoxGeometry(1.05, 1.85, 0.72);
  const vendMats = [libs.concreteMat, libs.concreteMat, libs.concreteMat, libs.concreteMat, libs.vendEmisMat, libs.concreteMat];
  const kawaraList = [libs.roofs.kawaraBlue, libs.roofs.kawaraRed, libs.roofs.kawaraDark];
  let vendingPlaced = 0;

  for (const b of data.buildings || []) {
    if (!b.polygon || b.polygon.length < 3) continue;
    const rng = makeRng(hashStr(b.id));
    const h = b.height || 9.0;

    if (b.zone === 'skyline') {
      const wGeo = createWallGeometry(b.polygon, 0, h, 20, 20);
      const rGeo = createRoofCapGeometry(b.polygon, h);
      root.add(new THREE.Mesh(wGeo, libs.skylineMat), new THREE.Mesh(rGeo, libs.skylineMat));
      continue;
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

    // Optional anime ink outline
    outlinesGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(createWallGeometry(b.polygon, 0, h, 10, 10), 28), libs.outlineMat));

    const { cx, cz, w, d } = polyCenterAndBounds(b.polygon);
    const pts = ensureCCW(b.polygon);

    // Roof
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

    // Street-facing 3D relief: cornice belt, shop awning, vertical Japanese signs, AC units, vending machines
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
      const nx = -(ebz - eaz) / eLen, nz = (ebx - eax) / eLen;
      const mx = (eax + ebx) * 0.5, mz = (eaz + ebz) * 0.5;

      // 3D Concrete cornice belt above 1F shopfront (adds crisp shadow overhang!)
      if (hasShop) {
        const belt = new THREE.Mesh(new THREE.BoxGeometry(eLen + 0.12, 0.26, 0.34), libs.concreteMat);
        belt.position.set(mx + nx * 0.14, shopH + 0.04, mz + nz * 0.14);
        belt.rotation.y = -eAng;
        belt.castShadow = true;
        root.add(belt);
      }

      // 1F Shopfront canvas awning
      if (hasShop && !b.landmark) {
        const awW = Math.min(eLen * 0.78, 7.2);
        const awning = new THREE.Mesh(new THREE.BoxGeometry(awW, 0.20, 1.18), libs.awningMats[hashStr(b.id) % libs.awningMats.length]);
        awning.position.set(mx + nx * 0.58, shopH - 0.12, mz + nz * 0.58);
        awning.rotation.y = -eAng;
        awning.rotation.x = 0.28;
        awning.castShadow = true;
        propsGroup.add(awning);
      }

      // Glowing Japanese signboard (袖看板 / 店名看板)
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

      if (hasShop && !b.landmark && vendingPlaced < 26 && rng() < 0.24) {
        const vx = eax + (ebx - eax) * 0.12 + nx * 0.48;
        const vz = eaz + (ebz - eaz) * 0.12 + nz * 0.48;
        const vm = new THREE.Mesh(vendBodyGeo, vendMats);
        vm.position.set(vx, 0.93, vz);
        vm.rotation.y = -eAng;
        vm.castShadow = true;
        propsGroup.add(vm);
        vendingPlaced++;
      }
    }
  }

  // 7. Trees (batched via InstancedMesh!)
  for (const t of data.trees || []) {
    const s = t.scale || 1.0;
    pushMat(matTrunks, t.x, 1.15 * s, t.z, 0, s, s, s);
    const offsets = [[0, 2.9, 0, 1.0], [0.65, 2.45, 0.35, 0.72], [-0.55, 2.55, -0.4, 0.76], [0.1, 3.55, -0.2, 0.65]];
    offsets.forEach(([ox, oy, oz, r], idx) => {
      pushMat(idx % 2 === 0 ? matFoliageA : matFoliageB, t.x + ox * s, oy * s, t.z + oz * s, 0, r * s, r * s, r * s);
    });
  }

  // Flush all InstancedMesh batches!
  const addBatch = (parent, mesh) => { if (mesh) parent.add(mesh); };
  addBatch(polesGroup, createInstancedBatch(new THREE.CylinderGeometry(0.11, 0.17, 7.7, 8), libs.poleMat, matPoles, true));
  addBatch(polesGroup, createInstancedBatch(new THREE.BoxGeometry(1.5, 0.1, 0.1), libs.darkMetalMat, matArms, false));
  addBatch(polesGroup, createInstancedBatch(new THREE.CylinderGeometry(0.24, 0.24, 0.65, 8), libs.poleMat, matTrans, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.CylinderGeometry(0.06, 0.08, 4.4, 6), libs.darkMetalMat, matLampPosts, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.SphereGeometry(0.16, 8, 8), libs.lampBulbMat, matLampBulbs, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.BoxGeometry(3.2, 0.18, 0.12), libs.concreteMat, matGuardrails, false));
  addBatch(propsGroup, createInstancedBatch(new THREE.BoxGeometry(0.75, 0.55, 0.34), libs.concreteMat, matACUnits, false));
  addBatch(root, createInstancedBatch(new THREE.CylinderGeometry(0.65, 0.65, 1.45, 10), libs.roofs.kawaraBlue, matTanks, true));
  addBatch(propsGroup, createInstancedBatch(new THREE.CylinderGeometry(0.14, 0.22, 2.3, 6), libs.trunkMat, matTrunks, true));
  addBatch(propsGroup, createInstancedBatch(new THREE.IcosahedronGeometry(1.15, 1), libs.foliageA, matFoliageA, true, true));
  addBatch(propsGroup, createInstancedBatch(new THREE.IcosahedronGeometry(1.15, 1), libs.foliageB, matFoliageB, true, true));

  // 8. Golden sunset dust motes
  const dustCount = 260;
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
    size: 0.38,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  root.add(dust);

  // 9. Silhouetted sunset birds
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
    update,
    getTrainInfo,
    stats: {
      core: (data.buildings || []).filter((b) => b.zone === 'core').length,
      skyline: (data.buildings || []).filter((b) => b.zone === 'skyline').length,
      roads: (data.roads || []).length,
    },
  };
}
