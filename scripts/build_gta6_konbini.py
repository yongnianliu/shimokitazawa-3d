#!/usr/bin/env python3
"""Assemble a GTA6-level photorealistic enterable convenience store in Blender 5.3
using real Sketchfab 3D stocked fridges, snack aisles, grocery shelves, cash register,
and PolyHaven scanned ceramic floor tiles & concrete facade panels.

Local Blender coords (exported to Three.js via glTF Y-up: x_3=x_b, y_3=z_b, z_3=-y_b):
  Width  X: [-2.9, +2.9] (5.8m)
  Depth  Y: [-2.7, +2.7] (5.4m) — Front entrance at Y = -2.7 (Three.js Z = +2.7!)
  Height Z: [0.0,  3.35] (3.35m)
"""

import math
import time
from pathlib import Path
import bpy
from mathutils import Vector

REPO = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
OUT_VERIFY = REPO / "raw/plateau_2025/verify_assets"
OUT_VERIFY.mkdir(parents=True, exist_ok=True)


def get_descendant_meshes(root):
    res = [root] if root.type == "MESH" else []
    for c in root.children:
        res.extend(get_descendant_meshes(c))
    return res


def get_world_bbox(root):
    ms = get_descendant_meshes(root)
    pts = [m.matrix_world @ Vector(c) for m in ms for c in m.bound_box]
    return (
        (min(p.x for p in pts), max(p.x for p in pts)),
        (min(p.y for p in pts), max(p.y for p in pts)),
        (min(p.z for p in pts), max(p.z for p in pts)),
    )


def duplicate_hierarchy(src_root, new_name, parent_col):
    # Recursively duplicate object hierarchy sharing mesh data (super lightweight in GLB!)
    def clone(obj, parent=None):
        co = obj.copy()
        co.name = new_name if parent is None else f"{new_name}_{obj.name}"
        parent_col.objects.link(co)
        if parent is not None:
            co.parent = parent
            co.matrix_parent_inverse = obj.matrix_parent_inverse.copy()
        for ch in obj.children:
            clone(ch, co)
        return co
    return clone(src_root, None)


def place_prop(root, target_x, target_y, target_z_min, rot_z_deg=0.0, scale_mult=1.0):
    root.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    if scale_mult != 1.0:
        root.scale = (root.scale.x * scale_mult, root.scale.y * scale_mult, root.scale.z * scale_mult)
    bpy.context.view_layer.update()
    bx, by, bz = get_world_bbox(root)
    cx = (bx[0] + bx[1]) * 0.5
    cy = (by[0] + by[1]) * 0.5
    root.location.x += target_x - cx
    root.location.y += target_y - cy
    root.location.z += target_z_min - bz[0]
    bpy.context.view_layer.update()


def make_box(name, size, loc, mat, col, uv_scale=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if uv_scale is not None:
        me = o.data
        uv = me.uv_layers.active
        sx, sy, sz = size
        for p in me.polygons:
            n = p.normal
            for li in p.loop_indices:
                v = me.vertices[me.loops[li].vertex_index].co
                if abs(n.z) > 0.7:
                    uv.data[li].uv = ((v.x + sx * 0.5) / uv_scale, (v.y + sy * 0.5) / uv_scale)
                elif abs(n.x) > 0.7:
                    uv.data[li].uv = ((v.y + sy * 0.5) / uv_scale, (v.z + sz * 0.5) / uv_scale)
                else:
                    uv.data[li].uv = ((v.x + sx * 0.5) / uv_scale, (v.z + sz * 0.5) / uv_scale)
    if mat:
        o.data.materials.append(mat)
    for c in list(o.users_collection):
        c.objects.unlink(o)
    col.objects.link(o)
    return o


def make_simple_mat(name, color, rough=0.6, metal=0.0, emis_col=None, emis_str=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emis_col is not None and emis_str > 0:
        bsdf.inputs["Emission Color"].default_value = (*emis_col, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emis_str
    if alpha < 0.99:
        bsdf.inputs["Alpha"].default_value = alpha
    return m


def make_konbini_fascia_mat():
    # Generate a crisp high-res weathered Japanese Konbini fascia texture via numpy (no PIL needed!)
    import numpy as np
    # Use external PNG if we render it via anaconda PIL, or solid sleek signage; we'll load assets/konbini_sign.png if present!
    sign_path = REPO / "raw/plateau_2025/verify_assets/konbini_fascia.png"
    m = bpy.data.materials.get("Konbini_Fascia_Mat") or bpy.data.materials.new("Konbini_Fascia_Mat")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.24
    if sign_path.exists():
        img = bpy.data.images.load(str(sign_path), check_existing=True)
        img.pack()
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 1.65
    return m


def main():
    scene = bpy.context.scene
    # Remove old preview cameras/lights & old Konbini_Arch collection if re-running
    for o in list(bpy.data.objects):
        if o.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(o, do_unlink=True)
    old_col = bpy.data.collections.get("Konbini_Arch")
    if old_col:
        for o in list(old_col.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.collections.remove(old_col)
    old_p = bpy.data.collections.get("Konbini_Props")
    if old_p:
        for o in list(old_p.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.collections.remove(old_p)

    arch_col = bpy.data.collections.new("Konbini_Arch")
    scene.collection.children.link(arch_col)
    prop_col = bpy.data.collections.new("Konbini_Props")
    scene.collection.children.link(prop_col)

    # Materials
    floor_mat = bpy.data.materials.get("marble_tiles") or make_simple_mat("FloorFallback", (0.78, 0.76, 0.72), 0.35)
    ext_wall_mat = bpy.data.materials.get("concrete_tile_facade") or make_simple_mat("ExtFallback", (0.65, 0.65, 0.64), 0.78)
    # Fix PolyHaven Mapping node scale to 1.0 since our custom UVs are already in meters (tiles = 2m)!
    for pm in (floor_mat, ext_wall_mat):
        if pm and pm.use_nodes:
            for n in pm.node_tree.nodes:
                if n.type == "MAPPING":
                    n.inputs["Scale"].default_value = (1.0, 1.0, 1.0)
            bsdf = next((n for n in pm.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if pm == floor_mat and bsdf:
                # Polished commercial convenience store ceramic tile sheen!
                pass

    int_wall_mat = make_simple_mat("Konbini_Wall_Int", (0.86, 0.85, 0.82), rough=0.72, metal=0.02)
    ceil_mat = make_simple_mat("Konbini_Ceiling", (0.90, 0.90, 0.88), rough=0.82)
    alu_mat = make_simple_mat("Konbini_AluFrame", (0.12, 0.13, 0.15), rough=0.34, metal=0.78)
    glass_mat = make_simple_mat("Konbini_Glass", (0.78, 0.90, 0.98), rough=0.06, metal=0.08, alpha=0.22)
    led_mat = make_simple_mat("Konbini_LED_Tube", (1.0, 0.98, 0.94), rough=0.2, emis_col=(0.98, 0.96, 0.92), emis_str=4.5)
    counter_mat = make_simple_mat("Konbini_Counter_Body", (0.20, 0.22, 0.25), rough=0.48, metal=0.18)
    counter_top_mat = make_simple_mat("Konbini_Counter_Top", (0.82, 0.79, 0.74), rough=0.26, metal=0.05)
    warmer_mat = make_simple_mat("Konbini_HotWarmer", (1.0, 0.72, 0.34), rough=0.15, emis_col=(1.0, 0.66, 0.25), emis_str=2.2, alpha=0.76)
    sidewalk_mat = make_simple_mat("Konbini_Sidewalk", (0.22, 0.23, 0.26), rough=0.78)
    braille_mat = make_simple_mat("Konbini_Braille", (0.84, 0.68, 0.14), rough=0.68)
    fascia_mat = make_konbini_fascia_mat()

    W, D, H = 5.8, 5.4, 3.35

    # 1. Architectural Shell (Tiled floor, Sidewalk apron, Walls, Acoustic ceiling + 6 recessed LED troffers)
    make_box("Konbini_Floor", (W, D, 0.06), (0, 0, 0.03), floor_mat, arch_col, uv_scale=2.0)
    make_box("Konbini_Sidewalk", (W + 1.4, 3.2, 0.04), (0, -D * 0.5 - 1.6, 0.02), sidewalk_mat, arch_col, uv_scale=2.0)
    make_box("Konbini_Braille", (0.34, 2.5, 0.014), (0, -D * 0.5 - 1.45, 0.045), braille_mat, arch_col)
    make_box("Konbini_EntryMat", (1.85, 0.95, 0.015), (0, -D * 0.5 + 0.55, 0.068), make_simple_mat("Konbini_Mat", (0.14, 0.16, 0.16), 0.92), arch_col)

    # Back, Left, Right walls (inner + outer cladding)
    make_box("Konbini_Wall_Back_In", (W, 0.14, H), (0, D * 0.5 - 0.07, H * 0.5), int_wall_mat, arch_col, uv_scale=2.0)
    make_box("Konbini_Wall_Back_Out", (W + 0.16, 0.08, H), (0, D * 0.5 + 0.04, H * 0.5), ext_wall_mat, arch_col, uv_scale=2.1)
    make_box("Konbini_Wall_Left_In", (0.14, D, H), (-W * 0.5 + 0.07, 0, H * 0.5), int_wall_mat, arch_col, uv_scale=2.0)
    make_box("Konbini_Wall_Left_Out", (0.08, D + 0.16, H), (-W * 0.5 - 0.04, 0, H * 0.5), ext_wall_mat, arch_col, uv_scale=2.1)
    make_box("Konbini_Wall_Right_In", (0.14, D, H), (W * 0.5 - 0.07, 0, H * 0.5), int_wall_mat, arch_col, uv_scale=2.0)
    make_box("Konbini_Wall_Right_Out", (0.08, D + 0.16, H), (W * 0.5 + 0.04, 0, H * 0.5), ext_wall_mat, arch_col, uv_scale=2.1)

    # Ceiling & Overhang Roof + Glowing Fascia Signboard
    make_box("Konbini_Ceiling", (W, D, 0.10), (0, 0, H - 0.05), ceil_mat, arch_col, uv_scale=1.2)
    make_box("Konbini_Roof", (W + 0.45, D + 0.65, 0.24), (0, -0.18, H + 0.12), ext_wall_mat, arch_col, uv_scale=2.1)
    make_box("Konbini_Fascia_Frame", (W + 0.48, 0.22, 0.78), (0, -D * 0.5 - 0.36, H - 0.14), alu_mat, arch_col)
    # Sign face slightly proud on -Y (front!)
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0, -D * 0.5 - 0.475, H - 0.14), rotation=(math.radians(90), 0, 0))
    sign_o = bpy.context.active_object
    sign_o.name = "Konbini_Fascia_Sign"
    sign_o.scale = (W + 0.38, 0.68, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    sign_o.data.materials.append(fascia_mat)
    for c in list(sign_o.users_collection): c.objects.unlink(sign_o)
    arch_col.objects.link(sign_o)

    # Recessed Ceiling Fluorescent LED Troffers (6 panels)
    for ly in (-1.55, 0.0, 1.55):
        for lx in (-1.35, 1.35):
            make_box(f"Konbini_LED_{lx:.1f}_{ly:.1f}", (1.35, 0.24, 0.03), (lx, ly, H - 0.11), led_mat, arch_col)

    # Front Storefront Aluminum Mullions + Glass Windows (doorway opening X in [-0.95, +0.95])
    side_w = (W - 1.9) * 0.5
    for sx in (-1, 1):
        cx = sx * (0.95 + side_w * 0.5)
        make_box(f"Konbini_Kick_{sx}", (side_w, 0.14, 0.36), (cx, -D * 0.5, 0.18), alu_mat, arch_col)
        make_box(f"Konbini_WinGlass_{sx}", (side_w - 0.08, 0.03, 2.28), (cx, -D * 0.5, 0.36 + 1.14), glass_mat, arch_col)
        make_box(f"Konbini_Post_{sx}", (0.09, 0.14, 2.75), (sx * 0.98, -D * 0.5, 1.375), alu_mat, arch_col)
    make_box("Konbini_Transom", (W, 0.14, 0.65), (0, -D * 0.5, 2.98), alu_mat, arch_col)

    # Sliding Glass Door Leaves (named strictly Konbini_Door_L & Konbini_Door_R for Three.js animation!)
    for sx, dname in ((-1, "Konbini_Door_L"), (1, "Konbini_Door_R")):
        # Parent Empty at resting door center so Three.js slides it smoothly along local X!
        door_grp = bpy.data.objects.new(dname, None)
        door_grp.location = (sx * 0.47, -D * 0.5 + 0.05, 0.06)
        arch_col.objects.link(door_grp)
        pane = make_box(f"{dname}_Glass", (0.92, 0.03, 2.38), (0, 0, 1.20), glass_mat, arch_col)
        pane.parent = door_grp
        bot = make_box(f"{dname}_FrameB", (0.94, 0.06, 0.11), (0, 0, 0.06), alu_mat, arch_col)
        bot.parent = door_grp
        side = make_box(f"{dname}_FrameS", (0.05, 0.06, 2.40), (-sx * 0.44, 0, 1.20), alu_mat, arch_col)
        side.parent = door_grp
        handle = make_box(f"{dname}_Stripe", (0.88, 0.04, 0.05), (0, 0, 1.22), make_simple_mat("Konbini_DoorStripe", (0.05, 0.62, 0.36), 0.35), arch_col)
        handle.parent = door_grp

    # 2. Checkout Counter on Left Side (X = -1.65, Y in [-0.8, +1.5]) + Hot Snack Warmer
    make_box("Konbini_Counter_Base", (0.78, 2.45, 0.90), (-1.52, 0.35, 0.48), counter_mat, arch_col)
    make_box("Konbini_Counter_Top", (0.88, 2.54, 0.06), (-1.52, 0.35, 0.96), counter_top_mat, arch_col)
    make_box("Konbini_HotWarmer", (0.42, 0.58, 0.44), (-1.48, -0.35, 1.21), warmer_mat, arch_col)

    # 3. Place REAL AAA Sketchfab 3D Merchandising Props inside the store!
    # Hide master templates after cloning
    masters = ["Prop_Fridge_Master", "Prop_SnackShelf_Master", "Prop_GroceryShelf_Master", "Prop_CashRegister_Master", "Prop_DrinkCoolerBank_Master"]
    src_fridge = bpy.data.objects.get("Prop_Fridge_Master")
    src_snack  = bpy.data.objects.get("Prop_SnackShelf_Master")
    src_groc   = bpy.data.objects.get("Prop_GroceryShelf_Master")
    src_reg    = bpy.data.objects.get("Prop_CashRegister_Master")

    # Back Wall Right: 3x Real 3D Stocked Coca-Cola Glass Refrigerators facing -Y (front door!)
    if src_fridge:
        # In lineup, fridge faced -X -> rotate +90° Z to face -Y! Wait: verify in preview!
        for idx, fx in enumerate((0.45, 1.32, 2.18)):
            f = duplicate_hierarchy(src_fridge, f"Konbini_Fridge_{idx}", prop_col)
            place_prop(f, fx, D * 0.5 - 0.58, 0.06, rot_z_deg=90.0, scale_mult=1.0)

    # Back Wall Left (behind counter / beside fridges): Stocked Grocery Shelf facing -Y
    if src_groc:
        g1 = duplicate_hierarchy(src_groc, "Konbini_Grocery_Back", prop_col)
        place_prop(g1, -1.15, D * 0.5 - 0.42, 0.06, rot_z_deg=0.0, scale_mult=1.05)

    # Right Wall: 2x Stocked Real 3D Snack Aisle Shelves facing -X (toward center aisle!)
    if src_snack:
        # In lineup, SnackShelf faced +X -> rotate 180° Z to face -X!
        s_r1 = duplicate_hierarchy(src_snack, "Konbini_Snack_Right1", prop_col)
        place_prop(s_r1, W * 0.5 - 0.44, -0.85, 0.06, rot_z_deg=180.0, scale_mult=0.92)
        s_r2 = duplicate_hierarchy(src_snack, "Konbini_Snack_Right2", prop_col)
        place_prop(s_r2, W * 0.5 - 0.44, 0.90, 0.06, rot_z_deg=180.0, scale_mult=0.92)

        # Center Island Gondola (back-to-back stocked snack shelves at X=+0.95, leaving generous aisle to counter!)
        s_c1 = duplicate_hierarchy(src_snack, "Konbini_Island_A", prop_col)
        place_prop(s_c1, 0.72, -0.35, 0.06, rot_z_deg=180.0, scale_mult=0.72)
        s_c2 = duplicate_hierarchy(src_snack, "Konbini_Island_B", prop_col)
        place_prop(s_c2, 1.18, -0.35, 0.06, rot_z_deg=0.0, scale_mult=0.72)

    # Cash Register on Checkout Counter facing +X (toward customer!)
    if src_reg:
        reg = duplicate_hierarchy(src_reg, "Konbini_POS_Register", prop_col)
        place_prop(reg, -1.48, 0.55, 0.99, rot_z_deg=90.0, scale_mult=1.25)

    # Delete original master templates & unused DrinkCoolerBank so scene is spotless!
    for mname in masters:
        m = bpy.data.objects.get(mname)
        if m:
            def del_tree(o):
                for ch in list(o.children): del_tree(ch)
                bpy.data.objects.remove(o, do_unlink=True)
            del_tree(m)

    # 4. Photorealistic Cycles Lighting Rig (Bright fluorescent interior + dusk exterior sky)
    light_col = bpy.data.collections.get("Konbini_Lights")
    if light_col:
        for o in list(light_col.objects): bpy.data.objects.remove(o, do_unlink=True)
    else:
        light_col = bpy.data.collections.new("Konbini_Lights")
        scene.collection.children.link(light_col)

    for ly in (-1.55, 0.0, 1.55):
        for lx in (-1.35, 1.35):
            ld = bpy.data.lights.new(f"CeilLED_{lx}_{ly}", type="AREA")
            ld.shape = "RECTANGLE"
            ld.size = 1.3
            ld.size_y = 0.25
            ld.energy = 115.0
            ld.color = (0.98, 0.96, 0.92)
            lo = bpy.data.objects.new(ld.name, ld)
            lo.location = (lx, ly, H - 0.16)
            light_col.objects.link(lo)

    # Warm hot-snack glow on counter
    wl = bpy.data.lights.new("WarmSnackL", type="POINT")
    wl.energy = 38.0
    wl.shadow_soft_size = 0.25
    wl.color = (1.0, 0.68, 0.32)
    wo = bpy.data.objects.new("WarmSnackL", wl)
    wo.location = (-1.15, -0.35, 1.35)
    light_col.objects.link(wo)

    # Subtle dusk exterior world
    world = bpy.data.worlds.new("KonbiniDuskWorld")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.14, 0.18, 0.30, 1.0)
    bg.inputs[1].default_value = 0.65

    bpy.ops.wm.save_as_mainfile(filepath=str(REPO / "raw/plateau_2025/konbini_gta6_v1.blend"))

    # 5. Render Cycles Metal Interior & Exterior Previews!
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.refresh_devices()
    for d in prefs.devices: d.use = (d.type == "METAL")
    scene.cycles.device = "GPU"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.render.resolution_x = 960
    scene.render.resolution_y = 680

    cam_d = bpy.data.cameras.new("PreviewCam")
    cam_d.lens = 24
    cam = bpy.data.objects.new("PreviewCam", cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam

    def snap(pos, target, fname):
        cam.location = Vector(pos)
        cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(OUT_VERIFY / fname)
        bpy.ops.render.render(write_still=True)

    snap((-0.3, -2.2, 1.55), (0.8, 1.6, 1.25), "konbini_gta6_interior.png")
    snap((0.4, -2.1, 1.55), (-1.5, 0.3, 1.15), "konbini_gta6_counter.png")
    snap((-3.2, -6.4, 1.75), (0.0, -1.2, 1.55), "konbini_gta6_exterior.png")
    bpy.data.objects.remove(cam, do_unlink=True)
    print("=== Rendered GTA6 Konbini interior, counter & exterior previews! ===")


if __name__ == "__main__":
    main()
