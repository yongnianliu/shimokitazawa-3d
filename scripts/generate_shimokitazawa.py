#!/usr/bin/env python3
"""Generate a clean, geographically faithful Shimokitazawa 260m×260m core + 500m skyline JSON.

Schema matches src/osmLoader.js (live Overpass API output) so both built-in data
and live OSM data feed identically into src/cityBuilder.js and Blender scripts.
"""

import json
import math
import random
from pathlib import Path

random.seed(42)

# Local metric coordinates in meters, centered near Shimokitazawa Station
# +X = East, +Z = South (Three.js right-handed Y-up convention)

ROADS = [
    # South-West Shotengai (下北沢南口商店街): runs from station south-westwards
    {
        "id": "r_minamiguchi",
        "name": "下北沢南口商店街",
        "kind": "shopping",
        "width": 6.6,
        "points": [[-8, 12], [-22, 28], [-44, 52], [-72, 82], [-108, 120]],
    },
    # Odakyu promenade (下北線路街 / 小田急跡地): NE to SW pedestrian corridor
    {
        "id": "r_odakyu_promenade",
        "name": "下北線路街",
        "kind": "promenade",
        "width": 10.5,
        "points": [[-130, 74], [-68, 42], [-10, 10], [54, -22], [130, -60]],
    },
    # Ichibangai Shotengai (一番街商店街): North shopping street curving NW to NE
    {
        "id": "r_ichibangai",
        "name": "一番街商店街",
        "kind": "shopping",
        "width": 6.4,
        "points": [[-125, -48], [-64, -52], [-12, -56], [42, -58], [125, -52]],
    },
    # Suzunari-dori (すずなり通り): East side commercial street running N-S
    {
        "id": "r_suzunari",
        "name": "すずなり通り",
        "kind": "main",
        "width": 7.4,
        "points": [[56, -125], [54, -56], [50, 4], [48, 66], [46, 128]],
    },
    # Chazawa-dori approach (茶沢通り側): Far East main avenue
    {
        "id": "r_east_ave",
        "name": "茶沢通り",
        "kind": "main",
        "width": 9.0,
        "points": [[108, -128], [108, -40], [106, 42], [106, 128]],
    },
    # West street (鎌倉通り側): West N-S street
    {
        "id": "r_west_st",
        "name": "西口通り",
        "kind": "street",
        "width": 6.2,
        "points": [[-78, -125], [-76, -50], [-74, 18], [-74, 84], [-72, 128]],
    },
    # Central North-South street from station north exit
    {
        "id": "r_north_exit",
        "name": "北口通り",
        "kind": "shopping",
        "width": 5.8,
        "points": [[-10, -125], [-11, -56], [-10, 6]],
    },
    # South-East theater & livehouse alley (本多劇場通り)
    {
        "id": "r_honda",
        "name": "本多劇場通り",
        "kind": "street",
        "width": 5.6,
        "points": [[-8, 12], [20, 24], [50, 34], [106, 40]],
    },
    # Southern cross street
    {
        "id": "r_south_cross",
        "name": "南西通り",
        "kind": "street",
        "width": 5.4,
        "points": [[-125, 86], [-72, 82], [-18, 76], [48, 70], [106, 72]],
    },
    # Roji-ura narrow alleys (路地裏)
    {
        "id": "r_alley_1",
        "name": "路地裏",
        "kind": "alley",
        "width": 3.6,
        "points": [[-44, -52], [-44, -12], [-42, 26]],
    },
    {
        "id": "r_alley_2",
        "name": "すずなり横丁",
        "kind": "alley",
        "width": 3.6,
        "points": [[18, -56], [20, -14], [20, 24], [18, 72]],
    },
    {
        "id": "r_alley_3",
        "name": "南口小路",
        "kind": "alley",
        "width": 3.4,
        "points": [[-16, 22], [-18, 76], [-18, 122]],
    },
    {
        "id": "r_alley_4",
        "name": "北沢小路",
        "kind": "alley",
        "width": 3.6,
        "points": [[52, -24], [80, -24], [108, -22]],
    },
    {
        "id": "r_alley_5",
        "name": "西口路地",
        "kind": "alley",
        "width": 3.4,
        "points": [[-125, -8], [-74, -6], [-44, -8]],
    },
]

# Elevated Keio Inokashira Line (京王井の頭線) running roughly E-W over the station
RAILWAYS = [
    {
        "id": "rail_inokashira",
        "name": "京王井の頭線",
        "elevated": True,
        "height": 6.4,
        "width": 7.6,
        "points": [[-240, -6], [-90, -3], [0, 0], [95, 3], [240, 8]],
    }
]

PLAZAS = [
    {
        "id": "plaza_station",
        "name": "下北沢駅前広場",
        "polygon": [[-24, 2], [14, -4], [18, 18], [-18, 22]],
    }
]


def point_seg_dist(px, pz, ax, az, bx, bz):
    vx, vz = bx - ax, bz - az
    wx, wz = px - ax, pz - az
    len2 = vx * vx + vz * vz
    if len2 < 1e-6:
        return math.hypot(px - ax, pz - az), (ax, az), 0.0
    t = max(0.0, min(1.0, (wx * vx + wz * vz) / len2))
    cx, cz = ax + t * vx, az + t * vz
    angle = math.atan2(vz, vx)
    return math.hypot(px - cx, pz - cz), (cx, cz), angle


def min_dist_to_corridors(px, pz, extra_margin=0.0):
    best_d = 1e9
    best_angle = 0.0
    best_kind = "street"
    for r in ROADS:
        pts = r["points"]
        hw = r["width"] * 0.5 + extra_margin
        for i in range(len(pts) - 1):
            d, _, ang = point_seg_dist(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1])
            clear = d - hw
            if clear < best_d:
                best_d = clear
                best_angle = ang
                best_kind = r["kind"]
    for rail in RAILWAYS:
        pts = rail["points"]
        hw = rail["width"] * 0.5 + 1.8 + extra_margin
        for i in range(len(pts) - 1):
            d, _, ang = point_seg_dist(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1])
            clear = d - hw
            if clear < best_d:
                best_d = clear
                best_angle = ang
                best_kind = "rail"
    # Keep station plaza open
    if -24 <= px <= 16 and -5 <= pz <= 22:
        best_d = min(best_d, -5.0)
    return best_d, best_angle, best_kind


def rect_poly(cx, cz, w, d, angle):
    ca, sa = math.cos(angle), math.sin(angle)
    hw, hd = w * 0.5, d * 0.5
    corners = [(-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)]
    return [[round(cx + x * ca - z * sa, 2), round(cz + x * sa + z * ca, 2)] for x, z in corners]


def poly_bbox(poly):
    xs = [p[0] for p in poly]
    zs = [p[1] for p in poly]
    return min(xs), max(xs), min(zs), max(zs)


def polys_overlap(p1, p2, pad=0.75):
    # Conservative SAT / circle + AABB check for rectangles/polygons
    x1a, x1b, z1a, z1b = poly_bbox(p1)
    x2a, x2b, z2a, z2b = poly_bbox(p2)
    if x1b + pad < x2a or x2b + pad < x1a or z1b + pad < z2a or z2b + pad < z1a:
        return False
    # Separating Axis Theorem for convex polygons
    for poly in (p1, p2):
        n = len(poly)
        for i in range(n):
            ax, az = poly[i]
            bx, bz = poly[(i + 1) % n]
            nx, nz = -(bz - az), (bx - ax)
            ln = math.hypot(nx, nz)
            if ln < 1e-6:
                continue
            nx /= ln
            nz /= ln
            proj1 = [p[0] * nx + p[1] * nz for p in p1]
            proj2 = [p[0] * nx + p[1] * nz for p in p2]
            if max(proj1) + pad < min(proj2) or max(proj2) + pad < min(proj1):
                return False
    return True


def poly_clear_of_roads(poly, margin=0.7):
    # Check vertices, edge midpoints, and center
    pts = list(poly)
    n = len(poly)
    cx = sum(p[0] for p in poly) / n
    cz = sum(p[1] for p in poly) / n
    pts.append([cx, cz])
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        pts.append([(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5])
    for px, pz in pts:
        clear, _, _ = min_dist_to_corridors(px, pz, extra_margin=margin)
        if clear < 0:
            return False
    return True


SHOP_SIGNS = [
    "古着", "珈琲", "喫茶", "レコード", "カレー", "ラーメン",
    "居酒屋", "ライブ", "書店", "雑貨", "パン", "バー",
    "劇場", "酒場", "音楽", "定食", "花屋", "洋品",
]

PALETTE_STYLES = ["cream_tile", "warm_plaster", "shibuya_concrete", "timber_retro", "terracotta_brick"]


def pick_building_props(cx, cz, is_streetfront, road_kind):
    dist_station = math.hypot(cx, cz)
    # Taller near station & main avenues, cozy 2-3F in back alleys
    if dist_station < 38:
        levels = random.choices([3, 4, 5, 6], weights=[25, 35, 25, 15])[0]
    elif road_kind in ("main", "promenade"):
        levels = random.choices([3, 4, 5, 6], weights=[30, 35, 25, 10])[0]
    elif road_kind == "shopping":
        levels = random.choices([2, 3, 4], weights=[40, 40, 20])[0]
    else:
        levels = random.choices([2, 3, 4], weights=[55, 35, 10])[0]

    floor_h = random.uniform(3.05, 3.45)
    height = round(levels * floor_h + (0.6 if is_streetfront else 0.2), 2)

    if levels <= 2:
        roof = random.choices(["gable", "flat"], weights=[68, 32])[0]
    elif levels == 3:
        roof = random.choices(["flat", "gable"], weights=[65, 35])[0]
    else:
        roof = "flat"

    style = random.choices(
        PALETTE_STYLES,
        weights=[30, 26, 18, 14, 12] if levels <= 3 else [28, 18, 34, 6, 14],
    )[0]

    has_shop = is_streetfront and (road_kind in ("shopping", "main", "promenade", "street") or random.random() < 0.55)
    sign_text = random.choice(SHOP_SIGNS) if has_shop else ""
    return levels, height, roof, style, has_shop, sign_text


def build_city():
    buildings = []
    bid = 1

    # 1. Iconic landmark: Shimokitazawa Station building (straddling Keio viaduct)
    station_poly = rect_poly(-2, -1, 30, 11, 0.03)
    buildings.append({
        "id": f"b_{bid}",
        "name": "下北沢駅",
        "polygon": station_poly,
        "height": 11.2,
        "levels": 3,
        "roof": "station",
        "style": "shibuya_concrete",
        "shop": True,
        "sign": "下北沢駅",
        "zone": "core",
        "landmark": True,
        "facing": math.pi * 0.5,
    })
    bid += 1

    # 2. Street-front buildings lined along every road segment (authentic Japanese lots!)
    for r in ROADS:
        pts = r["points"]
        hw = r["width"] * 0.5
        for i in range(len(pts) - 1):
            ax, az = pts[i]
            bx, bz = pts[i + 1]
            seg_len = math.hypot(bx - ax, bz - az)
            ang = math.atan2(bz - az, bx - ax)
            tx, tz = math.cos(ang), math.sin(ang)
            nx, nz = -tz, tx  # left normal

            for side in (-1, 1):
                s = 4.0
                while s < seg_len - 4.0:
                    w = random.uniform(6.2, 11.8) if r["kind"] != "alley" else random.uniform(5.2, 8.6)
                    d = random.uniform(7.2, 12.2) if r["kind"] != "alley" else random.uniform(6.0, 9.4)
                    offset = hw + 1.35 + d * 0.5
                    cx = ax + tx * s + nx * side * offset
                    cz = az + tz * s + nz * side * offset
                    s += w + random.uniform(0.9, 2.2)

                    if abs(cx) > 122 or abs(cz) > 122:
                        continue

                    poly = rect_poly(cx, cz, w, d, ang)
                    if not poly_clear_of_roads(poly, margin=0.55):
                        continue
                    if any(polys_overlap(poly, b["polygon"], pad=0.75) for b in buildings):
                        continue

                    levels, height, roof, style, has_shop, sign_text = pick_building_props(cx, cz, True, r["kind"])
                    # Facing angle pointing toward the road
                    facing = math.atan2(-nz * side, -nx * side)
                    buildings.append({
                        "id": f"b_{bid}",
                        "name": sign_text or "",
                        "polygon": poly,
                        "height": height,
                        "levels": levels,
                        "roof": roof,
                        "style": style,
                        "shop": has_shop,
                        "sign": sign_text,
                        "zone": "core",
                        "facing": round(facing, 3),
                    })
                    bid += 1

    # 3. Inner block infill buildings (creates dense Japanese urban fabric)
    for gx in range(-114, 115, 11):
        for gz in range(-114, 115, 11):
            cx = gx + random.uniform(-3.0, 3.0)
            cz = gz + random.uniform(-3.0, 3.0)
            clear, ang, rkind = min_dist_to_corridors(cx, cz, extra_margin=0.6)
            if clear < 4.5:
                continue
            w = random.uniform(6.5, 11.0)
            d = random.uniform(6.5, 10.5)
            # Snap angle slightly toward cardinal or nearest road
            snap_ang = ang if random.random() < 0.7 else random.choice([0.0, math.pi * 0.5])
            poly = rect_poly(cx, cz, w, d, snap_ang)
            if not poly_clear_of_roads(poly, margin=0.65):
                continue
            if any(polys_overlap(poly, b["polygon"], pad=0.85) for b in buildings):
                continue
            levels, height, roof, style, has_shop, sign_text = pick_building_props(cx, cz, False, rkind)
            buildings.append({
                "id": f"b_{bid}",
                "name": "",
                "polygon": poly,
                "height": height,
                "levels": levels,
                "roof": roof,
                "style": style,
                "shop": False,
                "sign": "",
                "zone": "core",
                "facing": round(snap_ang, 3),
            })
            bid += 1

    # 4. Outer Skyline Ring (130m to 250m from center) — lightweight silhouettes for anime horizon!
    skyline_count = 0
    for ring_idx in range(220):
        ang = random.uniform(0, math.tau)
        rad = random.uniform(134, 245)
        cx = math.cos(ang) * rad
        cz = math.sin(ang) * rad
        # Don't block elevated rail corridor
        if abs(cz - (cx * 0.03)) < 11:
            continue
        w = random.uniform(11, 24)
        d = random.uniform(10, 22)
        rot = random.choice([0.0, 0.12, -0.15, math.pi * 0.5])
        poly = rect_poly(cx, cz, w, d, rot)
        if any(polys_overlap(poly, b["polygon"], pad=2.0) for b in buildings if b["zone"] == "skyline"):
            continue
        # Occasional tall Shinjuku/Shibuya-direction towers on the far horizon for iconic Tokyo anime skyline!
        is_tower = rad > 180 and (cx > 40 or cz < -80) and random.random() < 0.22
        height = round(random.uniform(34, 62) if is_tower else random.uniform(9, 26), 1)
        buildings.append({
            "id": f"s_{bid}",
            "name": "",
            "polygon": poly,
            "height": height,
            "levels": max(2, int(height / 3.3)),
            "roof": "flat",
            "style": "skyline",
            "shop": False,
            "sign": "",
            "zone": "skyline",
            "facing": 0.0,
        })
        bid += 1
        skyline_count += 1

    # 5. Street trees & planters placed near promenade, plaza, and intersections
    trees = []
    # Along Odakyu promenade
    prom = ROADS[1]["points"]
    for i in range(len(prom) - 1):
        ax, az = prom[i]
        bx, bz = prom[i + 1]
        L = math.hypot(bx - ax, bz - az)
        tx, tz = (bx - ax) / L, (bz - az) / L
        nx, nz = -tz, tx
        for s in range(8, int(L) - 6, 15):
            for side in (-1, 1):
                px = ax + tx * s + nx * side * 4.5
                pz = az + tz * s + nz * side * 4.5
                if abs(px) < 115 and abs(pz) < 115 and not any(
                    polys_overlap(rect_poly(px, pz, 2.2, 2.2, 0), b["polygon"], pad=0.4) for b in buildings
                ):
                    trees.append({"x": round(px, 2), "z": round(pz, 2), "scale": round(random.uniform(0.85, 1.3), 2)})

    # Station plaza trees
    for px, pz in [(-16, 16), (-8, 18), (9, 14), (13, 6), (-18, 6)]:
        trees.append({"x": px, "z": pz, "scale": round(random.uniform(0.95, 1.25), 2)})

    data = {
        "meta": {
            "name": "東京・下北沢 (Shimokitazawa)",
            "subtitle": "260m × 260m 核心街区 + 500m 远景天际线",
            "lat": 35.6616,
            "lon": 139.6682,
            "source": "built-in-shimokitazawa",
            "coreRadius": 130,
        },
        "roads": ROADS,
        "railways": RAILWAYS,
        "plazas": PLAZAS,
        "buildings": buildings,
        "trees": trees,
    }

    out = Path("/home/antigravity/shimokitazawa-3d/data/shimokitazawa.json")
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    core_n = sum(1 for b in buildings if b["zone"] == "core")
    print(f"Generated {out}: {core_n} core buildings, {skyline_count} skyline buildings, {len(ROADS)} roads, {len(trees)} trees")


if __name__ == "__main__":
    build_city()
