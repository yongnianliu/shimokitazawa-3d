#!/usr/bin/env python3
"""Unpack PLATEAU 3D Tiles (.b3dm) into standalone .glb files and compute exact
WGS84 ECEF -> Local ENU (East-North-Up) transforms centered at Shimokitazawa Station.
"""

import json
import math
import struct
import sys
from pathlib import Path

# Shimokitazawa Station center (WGS84)
ORIGIN_LAT = 35.6616
ORIGIN_LON = 139.6682

# WGS84 ellipsoid constants
WGS84_A = 6378137.0
WGS84_F = 1.0 / 298.257223563
WGS84_E2 = WGS84_F * (2.0 - WGS84_F)


def llh_to_ecef(lat_deg: float, lon_deg: float, h: float = 0.0):
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    sin_lat, cos_lat = math.sin(lat), math.cos(lat)
    sin_lon, cos_lon = math.sin(lon), math.cos(lon)
    N = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sin_lat * sin_lat)
    x = (N + h) * cos_lat * cos_lon
    y = (N + h) * cos_lat * sin_lon
    z = (N * (1.0 - WGS84_E2) + h) * sin_lat
    return [x, y, z]


def ecef_to_enu_matrix(lat_deg: float, lon_deg: float):
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    sin_lat, cos_lat = math.sin(lat), math.cos(lat)
    sin_lon, cos_lon = math.sin(lon), math.cos(lon)
    return [
        [-sin_lon, cos_lon, 0.0],
        [-sin_lat * cos_lon, -sin_lat * sin_lon, cos_lat],
        [cos_lat * cos_lon, cos_lat * sin_lon, sin_lat],
    ]


def unpack_b3dm(b3dm_path: Path, out_glb: Path):
    raw = b3dm_path.read_bytes()
    magic, ver, blen, ftj, ftb, btj, btb = struct.unpack_from("<4s6I", raw, 0)
    assert magic == b"b3dm", f"Not a b3dm file: {b3dm_path}"

    off = 28
    ft = json.loads(raw[off : off + ftj].decode("utf-8").strip() or "{}")
    off += ftj + ftb + btj + btb
    glb = bytearray(raw[off:])

    gmagic, gver, glen, jlen, jtype = struct.unpack_from("<4s4I", glb, 0)
    assert gmagic == b"glTF", f"Embedded GLB missing in {b3dm_path}"
    gj = json.loads(glb[20 : 20 + jlen].decode("utf-8"))

    rtc = None
    if "RTC_CENTER" in ft:
        rtc = ft["RTC_CENTER"]
    elif "extensions" in gj and "CESIUM_RTC" in gj["extensions"]:
        rtc = gj["extensions"]["CESIUM_RTC"]["center"]

    # Strip CESIUM_RTC so Blender's glTF importer loads cleanly (we apply RTC ourselves)
    changed = False
    for key in ("extensionsUsed", "extensionsRequired"):
        if key in gj and "CESIUM_RTC" in gj[key]:
            gj[key] = [e for e in gj[key] if e != "CESIUM_RTC"]
            if not gj[key]:
                del gj[key]
            changed = True
    if "extensions" in gj and "CESIUM_RTC" in gj["extensions"]:
        del gj["extensions"]["CESIUM_RTC"]
        if not gj["extensions"]:
            del gj["extensions"]
        changed = True

    if changed:
        bin_tail = bytes(glb[20 + jlen :])
        new_json = json.dumps(gj, separators=(",", ":")).encode("utf-8")
        pad = (4 - (len(new_json) % 4)) % 4
        new_json += b" " * pad
        new_total = 12 + 8 + len(new_json) + len(bin_tail)
        glb = bytearray()
        glb += struct.pack("<4s2I", b"glTF", gver, new_total)
        glb += struct.pack("<2I", len(new_json), 0x4E4F534A)
        glb += new_json
        glb += bin_tail

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    out_glb.write_bytes(glb)
    return {
        "tile": b3dm_path.stem,
        "glb": str(out_glb),
        "rtc_ecef": rtc,
        "batch_length": ft.get("BATCH_LENGTH", 0),
        "images": len(gj.get("images", [])),
    }


def main():
    in_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(
        "/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d/raw/plateau_2025/13112_setagaya-ku_pref_2025_citygml_1_op_bldg_3dtiles_13112_setagaya-ku_lod2/data"
    )
    out_dir = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(
        "/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d/raw/plateau_2025/unpacked"
    )

    origin_ecef = llh_to_ecef(ORIGIN_LAT, ORIGIN_LON, 0.0)
    R = ecef_to_enu_matrix(ORIGIN_LAT, ORIGIN_LON)

    entries = []
    for p in sorted(in_dir.glob("*.b3dm")):
        info = unpack_b3dm(p, out_dir / f"{p.stem}.glb")
        rtc = info["rtc_ecef"]
        if rtc:
            d = [rtc[i] - origin_ecef[i] for i in range(3)]
            enu = [
                R[0][0] * d[0] + R[0][1] * d[1] + R[0][2] * d[2],
                R[1][0] * d[0] + R[1][1] * d[1] + R[1][2] * d[2],
                R[2][0] * d[0] + R[2][1] * d[1] + R[2][2] * d[2],
            ]
            info["rtc_enu"] = enu
        entries.append(info)
        print(f"Unpacked {p.name}: buildings={info['batch_length']}, images={info['images']}, rtc_enu={[round(v,1) for v in info.get('rtc_enu', [])]}")

    manifest = {
        "origin_lat": ORIGIN_LAT,
        "origin_lon": ORIGIN_LON,
        "origin_ecef": origin_ecef,
        "ecef_to_enu_rot": R,
        "tiles": entries,
    }
    mf_path = out_dir / "manifest.json"
    mf_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Wrote manifest: {mf_path} ({len(entries)} tiles)")


if __name__ == "__main__":
    main()
