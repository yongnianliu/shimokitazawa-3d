#!/usr/bin/env python3
"""Replace the 4 melted Tripo snack shelves inside konbini_gta6_gi.blend with
razor-sharp photorealistic Rendevr supermarket Drinks & Potato Chips shelves
(shared instanced mesh data + steel gondola plinths & spine panel)."""

import math
from pathlib import Path
import bpy
from mathutils import Vector, Matrix

REPO = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
SHELF_DIR = REPO / "raw/plateau_2025/shelves"
KONBINI_BLEND = REPO / "raw/plateau_2025/konbini_gta6_gi.blend"


def load_joined_shelf_mesh(blend_path: Path, name: str, target_polys: int):
    """Append all mesh objects from a shelf blend, bake their world transforms, join into
    ONE clean mesh centered at bottom-center (0, 0, 0) with front facing -Y, and decimate cleanly."""
    with bpy.data.libraries.load(str(blend_path), link=False) as (df, dt):
        dt.objects = list(df.objects)
    loaded = [o for o in dt.objects if o is not None]
    for o in loaded:
        bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()

    meshes = [o for o in loaded if o.type == "MESH" and len(o.data.polygons) > 0]
    if not meshes:
        raise RuntimeError(f"No meshes in {blend_path}")

    loaded_names = [o.name for o in loaded]
    # Apply world transforms to each mesh cleanly (detach from parent empties)
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        mw = m.matrix_world.copy()
        m.parent = None
        m.matrix_world = mw
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Remove leftover empties from that import
    for nm in loaded_names:
        o = bpy.data.objects.get(nm)
        if o and o != joined:
            bpy.data.objects.remove(o, do_unlink=True)

    # Clean UV-preserving decimation so labels/cans/bags stay razor sharp
    cur_polys = len(joined.data.polygons)
    if cur_polys > target_polys:
        mod = joined.modifiers.new("DecimateHQ", "DECIMATE")
        mod.ratio = target_polys / float(cur_polys)
        mod.delimit = {"UV", "SEAM"}
        bpy.ops.object.modifier_apply(modifier=mod.name)
        print(f"  [{name}] Decimated {cur_polys} -> {len(joined.data.polygons)} polys")

    # Center geometry so X in [-w/2, +w/2], Y in [-d/2, +d/2], Z in [0, h]
    verts = [v.co for v in joined.data.vertices]
    mn = Vector((min(v.x for v in verts), min(v.y for v in verts), min(v.z for v in verts)))
    mx = Vector((max(v.x for v in verts), max(v.y for v in verts), max(v.z for v in verts)))
    ctr_x = (mn.x + mx.x) * 0.5
    ctr_y = (mn.y + mx.y) * 0.5
    shift = Vector((-ctr_x, -ctr_y, -mn.z))
    for v in joined.data.vertices:
        v.co += shift
    joined.data.update()
    sz = mx - mn
    print(f"  [{name}] Normalized size: ({sz.x:.3f}, {sz.y:.3f}, {sz.z:.3f})m")

    joined.name = f"_{name}_Template"
    joined.data.name = f"{name}_Mesh"
    return joined, sz


def add_box(name, loc, size, mat):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    return o


def main():
    bpy.ops.wm.open_mainfile(filepath=str(KONBINI_BLEND))

    # 1. Remove all 4 old melted Tripo snack shelves & any previous upgraded gondola parts
    remove_prefixes = (
        "Konbini_Snack_Right1", "Konbini_Snack_Right2",
        "Konbini_Island_A", "Konbini_Island_B",
        "Konbini_HQ_", "Konbini_Gondola_",
    )
    removed = 0
    for o in list(bpy.data.objects):
        if any(o.name.startswith(p) for p in remove_prefixes):
            bpy.data.objects.remove(o, do_unlink=True)
            removed += 1
    bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
    print(f"Removed {removed} old melted Tripo snack shelf objects.")

    # 2. Load the 2 photorealistic Rendevr shelves
    drinks_tpl, d_sz = load_joined_shelf_mesh(SHELF_DIR / "drinks_shelf_raw.blend", "Konbini_HQ_Drinks", target_polys=38000)
    chips_tpl,  c_sz = load_joined_shelf_mesh(SHELF_DIR / "chips_shelf_raw.blend",  "Konbini_HQ_Chips",  target_polys=28000)

    # Clean matte white steel material for Konbini gondola frames/plinths/back-panels
    steel_mat = bpy.data.materials.get("Konbini_Gondola_Steel") or bpy.data.materials.new("Konbini_Gondola_Steel")
    steel_mat.use_nodes = True
    bsdf = next(n for n in steel_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.86, 0.87, 0.88, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.42
    bsdf.inputs["Metallic"].default_value = 0.08

    kick_mat = bpy.data.materials.get("Konbini_Gondola_Kick") or bpy.data.materials.new("Konbini_Gondola_Kick")
    kick_mat.use_nodes = True
    bsdf2 = next(n for n in kick_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf2.inputs["Base Color"].default_value = (0.22, 0.24, 0.26, 1.0)
    bsdf2.inputs["Roughness"].default_value = 0.55
    bsdf2.inputs["Metallic"].default_value = 0.15

    # Helper to place an instanced shelf cleanly:
    # Original shelf spans X (width), Y (depth, front = -Y), Z (height from 0).
    # rot_z = -pi/2 -> front faces -X (LEFT, into aisle from right wall or left side of island)
    # rot_z = +pi/2 -> front faces +X (RIGHT, into right aisle from right side of island)
    def place_shelf(inst_name, tpl_obj, tpl_sz, loc_xyz, rot_z, target_w, target_d, target_h):
        o = bpy.data.objects.new(inst_name, tpl_obj.data)
        bpy.context.scene.collection.objects.link(o)
        o.location = loc_xyz
        o.rotation_mode = "XYZ"
        o.rotation_euler = (0.0, 0.0, rot_z)
        o.scale = (target_w / tpl_sz.x, target_d / tpl_sz.y, target_h / tpl_sz.z)
        return o

    # --- RIGHT WALL (flush against right wall x=+2.72, fronts facing -X into right aisle) ---
    # 1) Back-right wall: Canned Drinks / Beer / Soda Shelf (y = +0.86)
    place_shelf("Konbini_HQ_Right_Drinks", drinks_tpl, d_sz, (2.50,  0.86, 0.16), -math.pi * 0.5, target_w=1.64, target_d=0.40, target_h=1.62)
    # 2) Front-right wall: Potato Chips / Pringles / Snacks Shelf (y = -0.84)
    place_shelf("Konbini_HQ_Right_Chips",  chips_tpl,  c_sz, (2.50, -0.84, 0.16), -math.pi * 0.5, target_w=1.64, target_d=0.42, target_h=1.42)
    # Continuous steel kick-base & white backing panel behind right-wall shelves
    add_box("Konbini_Gondola_RightKick", (2.50, 0.01, 0.08), (0.42, 3.36, 0.16), kick_mat)
    add_box("Konbini_Gondola_RightBack", (2.71, 0.01, 0.96), (0.04, 3.36, 1.92), steel_mat)

    # --- CENTER ISLAND GONDOLA (x = 0.96 center, y = -0.35, back-to-back facing BOTH aisles!) ---
    # 3) Left side of center island (facing -X toward checkout counter aisle): Chips & Snacks!
    place_shelf("Konbini_HQ_Island_Chips",  chips_tpl,  c_sz, (0.76, -0.35, 0.15), -math.pi * 0.5, target_w=1.38, target_d=0.36, target_h=1.24)
    # 4) Right side of center island (facing +X toward right aisle): Canned Drinks & Beverages!
    place_shelf("Konbini_HQ_Island_Drinks", drinks_tpl, d_sz, (1.16, -0.35, 0.15), +math.pi * 0.5, target_w=1.38, target_d=0.36, target_h=1.26)
    # Solid steel kick-base, central white back spine, and sleek end-caps for finished 7-Eleven gondola look!
    add_box("Konbini_Gondola_IslandKick",   (0.96, -0.35, 0.075), (0.76, 1.40, 0.15), kick_mat)
    add_box("Konbini_Gondola_IslandSpine",  (0.96, -0.35, 0.77),  (0.04, 1.40, 1.44), steel_mat)
    add_box("Konbini_Gondola_IslandCapTop", (0.96, -0.35, 1.495), (0.10, 1.42, 0.03), steel_mat)
    add_box("Konbini_Gondola_IslandCapF",   (0.96, -1.06, 0.75),  (0.76, 0.03, 1.50), steel_mat)
    add_box("Konbini_Gondola_IslandCapB",   (0.96,  0.36, 0.75),  (0.76, 0.03, 1.50), steel_mat)

    # Remove template objects (keep mesh data referenced by instances!)
    bpy.data.objects.remove(drinks_tpl, do_unlink=True)
    bpy.data.objects.remove(chips_tpl, do_unlink=True)

    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(KONBINI_BLEND))
    print("SAVED upgraded photorealistic Konbini to konbini_gta6_gi.blend!")


if __name__ == "__main__":
    main()
