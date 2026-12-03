#!/usr/bin/env python3
"""Fetch real OpenStreetMap data for any Japanese neighborhood via Overpass API
and normalize it to the exact JSON format consumed by src/cityBuilder.js and
scripts/blender_import.py.

Usage (on Mac mini M4 or any machine with internet access):
    python3 scripts/fetch_osm.py --preset shimokitazawa
    python3 scripts/fetch_osm.py --lat 35.6616 --lon 139.6682 --radius 220 --out data/shimokitazawa.json
"""

import argparse
import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

PRESETS = {
    "shimokitazawa": ("東京・下北沢", 35.6616, 139.6682),
    "shibuya": ("東京・渋谷センター街", 35.6604, 139.6989),
    "kabukicho": ("東京・新宿歌舞伎町", 35.6946, 139.7029),
    "jimbocho": ("東京・神保町", 35.6959, 139.7576),
    "yanaka": ("東京・谷中銀座", 35.7277, 139.7659),
}

OVERPASS_URL = "https://overpass-api.de/api/interpreter"


def latlon_to_xz(lat, lon, lat0, lon0):
    m_per_lat = 111132.92
    m_per_lon = 111412.84 * math.cos(math.radians(lat0))
    x = (lon - lon0) * m_per_lon
    z = -(lat - lat0) * m_per_lat
    return round(x, 2), round(z, 2)


def fetch_overpass(lat0, lon0, radius):
    dlat = radius / 111132.92
    dlon = radius / (111412.84 * math.cos(math.radians(lat0)))
    bbox = f"{lat0 - dlat:.6f},{lon0 - dlon:.6f},{lat0 + dlat:.6f},{lon0 + dlon:.6f}"
    query = (
        f"[out:json][timeout:30];("
        f'way["building"]({bbox});'
        f'way["highway"]({bbox});'
        f'way["railway"~"rail|light_rail|subway"]({bbox});'
        f'node["natural"="tree"]({bbox});'
        f");out body;>;out skel qt;"
    )
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    req = urllib.request.Request(OVERPASS_URL, data=data, headers={"User-Agent": "shimokitazawa-3d/1.0"})
    with urllib.request.urlopen(req, timeout=40) as resp:
        return json.loads(resp.read().decode("utf-8"))


def normalize(raw, name, lat0, lon0, core_radius=130):
    nodes = {el["id"]: (el["lat"], el["lon"]) for el in raw["elements"] if el["type"] == "node"}
    roads, railways, buildings, trees = [], [], [], []
    styles = ["cream_tile", "warm_plaster", "shibuya_concrete", "timber_retro", "terracotta_brick"]

    for el in raw["elements"]:
        if el["type"] == "node" and el.get("tags", {}).get("natural") == "tree":
            x, z = latlon_to_xz(el["lat"], el["lon"], lat0, lon0)
            trees.append({"x": x, "z": z, "scale": 1.0})
            continue
        if el["type"] != "way":
            continue
        tags = el.get("tags", {})
        pts = [list(latlon_to_xz(*nodes[nid], lat0, lon0)) for nid in el.get("nodes", []) if nid in nodes]
        if len(pts) < 2:
            continue

        if "building" in tags and len(pts) >= 4:
            poly = pts[:-1] if pts[0] == pts[-1] else pts
            if len(poly) < 3:
                continue
            cx = sum(p[0] for p in poly) / len(poly)
            cz = sum(p[1] for p in poly) / len(poly)
            zone = "core" if math.hypot(cx, cz) <= core_radius else "skyline"
            levels = int(float(tags.get("building:levels", 2 + (el["id"] % 3))))
            try:
                height = float(str(tags["height"]).replace("m", "").strip())
            except Exception:
                height = round(levels * 3.3 + 0.5, 2)
            buildings.append({
                "id": f"osm_{el['id']}",
                "name": tags.get("name", ""),
                "polygon": poly,
                "height": height,
                "levels": levels,
                "roof": "gable" if (levels <= 2 and el["id"] % 2 == 0) else "flat",
                "style": "skyline" if zone == "skyline" else styles[el["id"] % len(styles)],
                "shop": zone == "core" and (tags.get("building") in ("retail", "commercial") or "shop" in tags or el["id"] % 3 == 0),
                "sign": tags.get("name", "")[:6],
                "zone": zone,
                "facing": 0.0,
            })
        elif "highway" in tags:
            hw = tags["highway"]
            if hw in ("footway", "steps", "path", "cycleway") and len(pts) < 3:
                continue
            kind = "main" if hw in ("primary", "secondary", "tertiary") else ("shopping" if hw == "pedestrian" else ("alley" if hw in ("footway", "service") else "street"))
            width = {"main": 8.0, "shopping": 6.0, "street": 5.2, "alley": 3.2}[kind]
            roads.append({"id": f"r_{el['id']}", "name": tags.get("name", ""), "kind": kind, "width": width, "points": pts})
        elif "railway" in tags and tags.get("tunnel") != "yes":
            railways.append({
                "id": f"rail_{el['id']}",
                "name": tags.get("name", ""),
                "elevated": tags.get("bridge") == "yes" or int(tags.get("layer", 0)) > 0,
                "height": 6.4 if (tags.get("bridge") == "yes" or int(tags.get("layer", 0)) > 0) else 0.4,
                "width": 7.2,
                "points": pts,
            })

    return {
        "meta": {"name": name, "subtitle": "OpenStreetMap 真实街区数据", "lat": lat0, "lon": lon0, "source": "osm-overpass", "coreRadius": core_radius},
        "roads": roads,
        "railways": railways,
        "plazas": [],
        "buildings": buildings,
        "trees": trees,
    }


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--preset", choices=PRESETS.keys())
    p.add_argument("--lat", type=float)
    p.add_argument("--lon", type=float)
    p.add_argument("--name", default="Custom District")
    p.add_argument("--radius", type=int, default=220)
    p.add_argument("--out", default="data/shimokitazawa.json")
    args = p.parse_args()

    if args.preset:
        name, lat, lon = PRESETS[args.preset]
    else:
        name, lat, lon = args.name, args.lat, args.lon

    print(f"Fetching OSM data for {name} ({lat}, {lon}, r={args.radius}m)...")
    raw = fetch_overpass(lat, lon, args.radius)
    out_data = normalize(raw, name, lat, lon)
    Path(args.out).write_text(json.dumps(out_data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Saved {args.out}: {len(out_data['buildings'])} buildings, {len(out_data['roads'])} roads")


if __name__ == "__main__":
    main()
