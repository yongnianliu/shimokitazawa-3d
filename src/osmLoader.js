/* =========================================================
 *  Client-side Live OpenStreetMap (Overpass API) Loader
 *  Runs directly in the user's phone/desktop browser!
 * ========================================================= */

export const OSM_PRESETS = {
  shimokitazawa: { name: '東京・下北沢 (OSM 实时)', lat: 35.6616, lon: 139.6682, radius: 190 },
  shibuya: { name: '東京・渋谷センター街 (OSM 实时)', lat: 35.6604, lon: 139.6989, radius: 180 },
  kabukicho: { name: '東京・新宿歌舞伎町 (OSM 实时)', lat: 35.6946, lon: 139.7029, radius: 185 },
  jimbocho: { name: '東京・神保町 (OSM 实时)', lat: 35.6959, lon: 139.7576, radius: 190 },
};

const FALLBACK_SIGNS = ['珈琲', '古着', '喫茶', '書店', 'ラーメン', '居酒屋', '音楽', '雑貨', 'カレー', 'バー'];
const STYLES = ['cream_tile', 'warm_plaster', 'shibuya_concrete', 'timber_retro', 'terracotta_brick'];

function latlonToXZ(lat, lon, lat0, lon0) {
  const mPerLat = 111132.92;
  const mPerLon = 111412.84 * Math.cos((lat0 * Math.PI) / 180);
  return [
    Math.round((lon - lon0) * mPerLon * 100) / 100,
    Math.round(-(lat - lat0) * mPerLat * 100) / 100,
  ];
}

export async function fetchLiveOSM(presetKey) {
  const preset = OSM_PRESETS[presetKey] || OSM_PRESETS.shimokitazawa;
  const { name, lat, lon, radius } = preset;
  const dLat = radius / 111132.92;
  const dLon = radius / (111412.84 * Math.cos((lat * Math.PI) / 180));
  const bbox = `${(lat - dLat).toFixed(6)},${(lon - dLon).toFixed(6)},${(lat + dLat).toFixed(6)},${(lon + dLon).toFixed(6)}`;

  const query = `[out:json][timeout:25];(` +
    `way["building"](${bbox});` +
    `way["highway"](${bbox});` +
    `way["railway"~"rail|light_rail|subway"](${bbox});` +
    `node["natural"="tree"](${bbox});` +
    `);out body;>;out skel qt;`;

  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  let raw = null;
  let lastErr = null;
  for (const url of endpoints) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      raw = await resp.json();
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (!raw) throw lastErr || new Error('Overpass API 请求失败');

  const nodes = new Map();
  for (const el of raw.elements) {
    if (el.type === 'node') nodes.set(el.id, [el.lat, el.lon]);
  }

  const roads = [];
  const railways = [];
  const buildings = [];
  const trees = [];
  const coreRadius = 125;

  for (const el of raw.elements) {
    if (el.type === 'node' && el.tags?.natural === 'tree') {
      const [x, z] = latlonToXZ(el.lat, el.lon, lat, lon);
      trees.push({ x, z, scale: 1.0 });
      continue;
    }
    if (el.type !== 'way' || !el.nodes?.length) continue;
    const tags = el.tags || {};
    const pts = [];
    for (const nid of el.nodes) {
      const ll = nodes.get(nid);
      if (ll) pts.push(latlonToXZ(ll[0], ll[1], lat, lon));
    }
    if (pts.length < 2) continue;

    if (tags.building && pts.length >= 4) {
      const first = pts[0], last = pts[pts.length - 1];
      const poly = (first[0] === last[0] && first[1] === last[1]) ? pts.slice(0, -1) : pts;
      if (poly.length < 3) continue;
      let cx = 0, cz = 0;
      for (const p of poly) { cx += p[0]; cz += p[1]; }
      cx /= poly.length; cz /= poly.length;
      const dist = Math.hypot(cx, cz);
      const zone = dist <= coreRadius ? 'core' : 'skyline';

      let levels = parseInt(tags['building:levels'], 10);
      if (!Number.isFinite(levels) || levels < 1) {
        levels = 2 + (el.id % (presetKey === 'kabukicho' || presetKey === 'shibuya' ? 5 : 3));
      }
      let height = parseFloat(String(tags.height || '').replace('m', ''));
      if (!Number.isFinite(height) || height < 2.5) height = Math.round((levels * 3.3 + 0.5) * 10) / 10;

      const isShop = zone === 'core' && (tags.shop || tags.building === 'retail' || tags.building === 'commercial' || el.id % 3 === 0);
      const sign = isShop ? ((tags.name || '').slice(0, 5) || FALLBACK_SIGNS[el.id % FALLBACK_SIGNS.length]) : '';

      buildings.push({
        id: `osm_${el.id}`,
        name: tags.name || '',
        polygon: poly,
        height,
        levels,
        roof: levels <= 2 && el.id % 2 === 0 ? 'gable' : 'flat',
        style: zone === 'skyline' ? 'skyline' : STYLES[el.id % STYLES.length],
        shop: Boolean(isShop),
        sign,
        zone,
        facing: 0,
      });
    } else if (tags.highway) {
      const hw = tags.highway;
      if (hw === 'steps' || hw === 'crossing' || hw === 'elevator') continue;
      const kind = ['primary', 'secondary', 'tertiary'].includes(hw)
        ? 'main'
        : hw === 'pedestrian'
          ? 'shopping'
          : ['footway', 'service', 'path'].includes(hw)
            ? 'alley'
            : 'street';
      const width = { main: 8.2, shopping: 6.2, street: 5.2, alley: 3.1 }[kind];
      roads.push({ id: `r_${el.id}`, name: tags.name || '', kind, width, points: pts });
    } else if (tags.railway && tags.tunnel !== 'yes') {
      const elevated = tags.bridge === 'yes' || Number(tags.layer || 0) > 0;
      railways.push({
        id: `rail_${el.id}`,
        name: tags.name || '',
        elevated,
        height: elevated ? 6.4 : 0.45,
        width: 7.2,
        points: pts,
      });
    }
  }

  return {
    meta: {
      name,
      subtitle: `实时 OSM 数据 · ${buildings.filter((b) => b.zone === 'core').length} 栋核心建筑`,
      lat,
      lon,
      source: 'osm-live',
      coreRadius,
    },
    roads,
    railways,
    plazas: [],
    buildings,
    trees,
  };
}
