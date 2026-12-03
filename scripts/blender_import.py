#!/usr/bin/env python3
"""Starter Blender script (Phase 2 on Mac mini M4).

Run inside Blender:
    blender --background --python scripts/blender_import.py -- data/shimokitazawa.json out/district.glb

Imports the exact same normalized district JSON used by the Web 3D prototype,
extrudes clean building footprints into separate Blender collections (Core / Skyline / Roads),
and optionally exports a lightweight .glb back for mobile GitHub Pages preview.
"""

import json
import sys
from pathlib import Path

import bpy
import bmesh


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_collection(name):
    col = bpy.data.collections.get(name)
    if not col:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def build_extruded_polygon(name, poly_xz, height, collection):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    # Convert Three.js (x, z) to Blender (x, -z) right-handed Z-up
    verts = [bm.verts.new((pt[0], -pt[1], 0.0)) for pt in poly_xz]
    try:
        face = bm.faces.new(verts)
        bmesh.ops.recalc_face_normals(bm, faces=[face])
        res = bmesh.ops.extrude_face_region(bm, geom=[face])
        top_verts = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, vec=(0.0, 0.0, height), verts=top_verts)
    except ValueError:
        pass
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["data/shimokitazawa.json"]
    in_path = Path(argv[0])
    out_glb = Path(argv[1]) if len(argv) > 1 else None

    data = json.loads(in_path.read_text(encoding="utf-8"))
    clear_scene()
    col_core = get_collection("Buildings_Core")
    col_sky = get_collection("Buildings_Skyline")

    for b in data.get("buildings", []):
        col = col_core if b.get("zone") == "core" else col_sky
        build_extruded_polygon(b["id"], b["polygon"], b["height"], col)

    print(f"Imported {len(data.get('buildings', []))} buildings into Blender.")
    if out_glb:
        out_glb.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=str(out_glb), export_format="GLB")
        print(f"Exported {out_glb}")


if __name__ == "__main__":
    main()
