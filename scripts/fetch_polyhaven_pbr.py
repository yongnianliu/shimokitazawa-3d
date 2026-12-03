#!/usr/bin/env python3
"""Download 5 CC0 photogrammetry PBR texture sets (1K) from PolyHaven's public API
for photorealistic Tokyo Shimokitazawa concrete, brick, plaster, roof, and asphalt.
"""

import json
import urllib.request
from pathlib import Path

OUT_DIR = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d/raw/plateau_2025/polyhaven")
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Search categories & pick reliable CC0 PolyHaven texture IDs dynamically via API
TARGETS = {
    "concrete": ["concrete_wall_008", "weathered_plaster_wall", "concrete_layers_02", "plastered_wall_02"],
    "brick":    ["red_brick_03", "brick_wall_001", "weathered_brown_planks", "medieval_red_brick"],
    "plaster":  ["plastered_wall", "painted_plaster_wall", "rough_plaster_brick", "beige_wall_001"],
    "asphalt":  ["asphalt_02", "asphalt_04", "asphalt_track", "asphalt_pit_lane"],
    "roof":     ["roof_slates_02", "corrugated_iron_02", "roof_07", "clay_roof_tiles"],
}

HEADERS = {"User-Agent": "Shimokitazawa3D-BlenderPipeline/1.0"}


def fetch_json(url: str):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def download_file(url: str, dest: Path):
    if dest.exists() and dest.stat().st_size > 1024:
        print(f"  skip (exists) {dest.name}")
        return
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as r:
        dest.write_bytes(r.read())
    print(f"  saved {dest.name} ({dest.stat().st_size / 1024:.0f} KB)")


def pick_url(files_json, map_keys):
    for mk in map_keys:
        if mk in files_json:
            res_dict = files_json[mk]
            for res in ("1k", "2k"):
                if res in res_dict:
                    for fmt in ("jpg", "png"):
                        if fmt in res_dict[res] and "url" in res_dict[res][fmt]:
                            return res_dict[res][fmt]["url"], fmt
    return None, None


def main():
    all_tex = fetch_json("https://api.polyhaven.com/assets?t=textures")
    print(f"PolyHaven texture catalog loaded: {len(all_tex)} CC0 assets")

    for role, candidates in TARGETS.items():
        chosen = None
        for cid in candidates:
            if cid in all_tex:
                chosen = cid
                break
        if not chosen:
            # Fallback keyword search in catalog
            for k in all_tex:
                if role in k:
                    chosen = k
                    break
        print(f"[{role}] -> {chosen}")
        fj = fetch_json(f"https://api.polyhaven.com/files/{chosen}")
        role_dir = OUT_DIR / role
        role_dir.mkdir(parents=True, exist_ok=True)
        for slot, keys in [
            ("albedo", ["Diffuse", "col", "albedo"]),
            ("normal", ["nor_gl", "Normal"]),
            ("rough",  ["Rough", "roughness"]),
        ]:
            url, fmt = pick_url(fj, keys)
            if url:
                download_file(url, role_dir / f"{role}_{slot}.{fmt}")
            else:
                print(f"  warning: no {slot} map for {chosen}")


if __name__ == "__main__":
    main()
