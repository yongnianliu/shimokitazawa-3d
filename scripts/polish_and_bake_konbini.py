#!/usr/bin/env python3
"""Polish GTA6 Konbini interior (stock 3D drink bottles in all 3 fridges, add backlit Japanese
counter menu board & wood trim, fix fascia centering, tune filmic lighting), bake 1024x1024
Cycles M4 Metal RGB GI lightmap (`konbini_gi_linear.npy`), and export Draco+WebP `assets/konbini.glb`
with strict TEXCOORD_1 (`UVMap_GI`) on static meshes and animated door nodes `Konbini_Door_L/R`.
"""

import math
import time
from pathlib import Path
import numpy as np
import bpy
import bmesh
from mathutils import Vector

REPO = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
OUT_GLB = REPO / "assets/konbini.glb"
BAKE_DIR = REPO / "raw/plateau_2025/bakes"
OUT_NPY = BAKE_DIR / "konbini_gi_linear.npy"
OUT_VERIFY = REPO / "raw/plateau_2025/verify_assets"
BAKE_DIR.mkdir(parents=True, exist_ok=True)


def make_mat(name, col, rough=0.5, metal=0.0, emis=None, emis_str=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*col, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emis and emis_str > 0:
        bsdf.inputs["Emission Color"].default_value = (*emis, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emis_str
    return m


def stock_fridges(arch_col):
    # Create 1 unified mesh containing rows of real 3D glossy PET bottles & aluminum cans
    # neatly seated on all 4 wire shelves inside Konbini_Fridge_0, 1, 2 (x = 0.45, 1.32, 2.18, y = 2.12)!
    drink_mats = [
        make_mat("Drink_Cola",   (0.72, 0.05, 0.06), rough=0.14, metal=0.12),
        make_mat("Drink_Tea",    (0.14, 0.46, 0.16), rough=0.18, metal=0.04),
        make_mat("Drink_Pocari", (0.10, 0.42, 0.78), rough=0.16, metal=0.06),
        make_mat("Drink_Coffee", (0.24, 0.14, 0.09), rough=0.22, metal=0.55),
        make_mat("Drink_Beer",   (0.86, 0.68, 0.16), rough=0.20, metal=0.72),
        make_mat("Drink_Lemon",  (0.90, 0.78, 0.14), rough=0.18, metal=0.08),
    ]
    me = bpy.data.meshes.new("Konbini_Fridge_Drinks_Mesh")
    obj = bpy.data.objects.new("Konbini_Fridge_Drinks", me)
    arch_col.objects.link(obj)
    for m in drink_mats:
        me.materials.append(m)

    bm = bmesh.new()
    fridge_xs = (0.45, 1.32, 2.18)
    shelf_zs = (0.58, 0.90, 1.22, 1.54)
    y_rows = (1.96, 2.12, 2.26)
    for fi, fx in enumerate(fridge_xs):
        for si, sz in enumerate(shelf_zs):
            mat_idx = (fi * 2 + si) % len(drink_mats)
            is_can = (si % 2 == 1)
            r = 0.032 if is_can else 0.034
            h = 0.125 if is_can else 0.195
            for yr in y_rows:
                for col_i in range(6):
                    bx = fx - 0.24 + col_i * 0.096
                    # Cylinder body
                    ret = bmesh.ops.create_cone(
                        bm, cap_ends=True, cap_tris=False, segments=10,
                        radius1=r, radius2=r * (0.95 if is_can else 0.85), depth=h,
                    )
                    # Translate vertices explicitly (compatible everywhere)
                    for v in ret["verts"]:
                        v.co.x += bx
                        v.co.y += yr
                        v.co.z += sz + h * 0.5
                    for f in bm.faces:
                        if all(v in ret["verts"] for v in f.verts):
                            f.material_index = mat_idx

    bm.to_mesh(me)
    bm.free()
    # Add clean UV0
    me.uv_layers.new(name="UVMap")
    return obj


def main():
    t0 = time.time()
    scene = bpy.context.scene
    arch_col = bpy.data.collections.get("Konbini_Arch") or scene.collection

    # 1. Remove plain glowing cube on counter
    hw = bpy.data.objects.get("Konbini_HotWarmer")
    if hw:
        bpy.data.objects.remove(hw, do_unlink=True)

    # 2. Add warm oak wood trim on counter front + dark charcoal lower wall wainscot + backlit Japanese Menu Board
    wood_mat = make_mat("Konbini_WoodTrim", (0.36, 0.22, 0.12), rough=0.45, metal=0.02)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-1.12, 0.35, 0.48))
    trim = bpy.context.active_object
    trim.name = "Konbini_Counter_WoodPanel"
    trim.scale = (0.04, 2.40, 0.84)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    trim.data.materials.append(wood_mat)
    for c in list(trim.users_collection): c.objects.unlink(trim)
    arch_col.objects.link(trim)

    # Lower wainscot on left wall behind clerk
    wain_mat = make_mat("Konbini_Wainscot", (0.16, 0.18, 0.21), rough=0.58, metal=0.08)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-2.74, 0.35, 0.62))
    wain = bpy.context.active_object
    wain.name = "Konbini_Wall_Wainscot"
    wain.scale = (0.04, 4.8, 1.15)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    wain.data.materials.append(wain_mat)
    for c in list(wain.users_collection): c.objects.unlink(wain)
    arch_col.objects.link(wain)

    # Backlit Japanese Coffee & Hot-Snack Menu Board mounted on left wall behind clerk!
    menu_path = OUT_VERIFY / "konbini_menu_board.png"
    menu_mat = bpy.data.materials.new("Konbini_MenuBoard_Mat")
    menu_mat.use_nodes = True
    nt = menu_mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.28
    m_img = bpy.data.images.load(str(menu_path))
    m_img.pack()
    m_tex = nt.nodes.new("ShaderNodeTexImage")
    m_tex.image = m_img
    nt.links.new(m_tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(m_tex.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 0.85

    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(-2.73, 0.35, 1.98), rotation=(math.radians(90), 0, math.radians(90)))
    mb = bpy.context.active_object
    mb.name = "Konbini_MenuBoard"
    mb.scale = (1.0, 2.35, 1.18)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mb.data.materials.append(menu_mat)
    for c in list(mb.users_collection): c.objects.unlink(mb)
    arch_col.objects.link(mb)

    # 3. Stock all 3 Coca-Cola refrigerators with real 3D glossy drink bottles & cans!
    stock_fridges(arch_col)

    # 4. Fix Fascia Sign vertical centering so green stripe isn't clipped by overhang
    sign = bpy.data.objects.get("Konbini_Fascia_Sign")
    if sign:
        sign.location.z = 3.16
        sign.location.y = -3.19
        sign.scale = (1.0, 1.0, 0.94)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # 5. Tune interior ceiling LEDs for crisp filmic contrast (not blown-out white)
    for o in bpy.data.objects:
        if o.type == "LIGHT" and o.name.startswith("CeilLED"):
            o.data.energy = 68.0
            o.data.color = (0.98, 0.96, 0.91)
        elif o.type == "LIGHT" and o.name == "WarmSnackL":
            o.data.energy = 26.0
            o.location = (-1.2, 0.35, 1.45)

    # Soften interior white wall albedo slightly so shadows & bounce read richer
    wi = bpy.data.materials.get("Konbini_Wall_Int")
    if wi and wi.use_nodes:
        bsdf = next(n for n in wi.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Base Color"].default_value = (0.76, 0.75, 0.72, 1.0)

    # 6. Render Final Cycles Metal Interior Preview BEFORE baking!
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

    cam_d = bpy.data.cameras.new("FinalPrevCam")
    cam_d.lens = 24
    cam = bpy.data.objects.new("FinalPrevCam", cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam

    cam.location = Vector((-0.25, -2.25, 1.55))
    cam.rotation_euler = (Vector((0.65, 1.8, 1.22)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(OUT_VERIFY / "konbini_gta6_final_int.png")
    bpy.ops.render.render(write_still=True)

    cam.location = Vector((0.55, -2.15, 1.55))
    cam.rotation_euler = (Vector((-1.7, 0.35, 1.35)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(OUT_VERIFY / "konbini_gta6_final_counter.png")
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)
    print("Rendered final GTA6 Konbini interior & counter previews!")

    # 7. Bake unified 1024x1024 Cycles Metal GI lightmap across ALL static architectural + counter + floor + wall meshes!
    #    (Exclude sliding doors & glass panes & tiny 200-piece tin meshes? Actually bake architecture + counter + large shelves!)
    static_meshes = []
    for o in bpy.data.objects:
        if o.type != "MESH" or len(o.data.polygons) == 0:
            continue
        nm = o.name.lower()
        if "door" in nm or "glass" in nm or "winglass" in nm or "fascia_sign" in nm or "led_" in nm or "menuboard" in nm:
            continue
        static_meshes.append(o)

    print(f"Preparing unified UVMap_GI across {len(static_meshes)} static Konbini meshes...")
    for o in static_meshes:
        if o.data.users > 1:
            o.data = o.data.copy()
        me = o.data
        if len(me.uv_layers) == 0:
            me.uv_layers.new(name="UVMap")
        primary = me.uv_layers[0].name
        for uv in list(me.uv_layers):
            if uv.name != primary and uv.name != "UVMap_GI":
                me.uv_layers.remove(uv)
        uv_gi = me.uv_layers.get("UVMap_GI") or me.uv_layers.new(name="UVMap_GI")
        me.uv_layers.active = uv_gi

    bpy.ops.object.select_all(action="DESELECT")
    for o in static_meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = static_meshes[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(78.0), margin_method="ADD", island_margin=0.0012, correct_aspect=True, scale_to_bounds=True)
    bpy.ops.uv.pack_islands(margin_method="ADD", margin=0.0012, rotate=True, scale=True, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")

    lm_img = bpy.data.images.new("Konbini_GI_HDR", width=1024, height=1024, alpha=False, float_buffer=True)
    lm_img.colorspace_settings.name = "Linear Rec.709"

    static_mats = {m for o in static_meshes for m in o.data.materials if m and m.use_nodes}
    bake_nodes = []
    for m in static_mats:
        nt = m.node_tree
        for n in nt.nodes: n.select = False
        bn = nt.nodes.new("ShaderNodeTexImage")
        bn.name = "_GI_Bake_Target"
        bn.image = lm_img
        bn.select = True
        nt.nodes.active = bn
        bake_nodes.append((nt, bn))

    scene.cycles.samples = 48
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.render.bake.target = "IMAGE_TEXTURES"
    scene.render.bake.margin = 4
    scene.render.bake.margin_type = "EXTEND"

    t_bk = time.time()
    bpy.ops.object.select_all(action="DESELECT")
    for o in static_meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = static_meshes[0]
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=4)
    print(f"Baked 1024x1024 Konbini Cycles GI in {time.time() - t_bk:.1f}s")

    for nt, bn in bake_nodes:
        nt.nodes.remove(bn)

    pix = np.empty(1024 * 1024 * 4, dtype=np.float32)
    lm_img.pixels.foreach_get(pix)
    rgba = pix.reshape((1024, 1024, 4))
    rgb_lin = np.flipud(rgba[:, :, :3]).copy()
    np.save(OUT_NPY, rgb_lin)
    nz = rgb_lin[rgb_lin.max(axis=2) > 1e-4]
    print(f"Konbini GI stats: p50={np.median(nz):.3f}, p95={np.percentile(nz,95):.3f}, p99={np.percentile(nz,99):.3f}, max={nz.max():.3f}")

    # Force TEXCOORD_1 export via 4x4 white dummy on Occlusion
    dummy = bpy.data.images.new("_UV2_Keep_Dummy", width=4, height=4, alpha=False)
    dummy.pixels.foreach_set([1.0] * 64)
    dummy.colorspace_settings.name = "Non-Color"
    dummy.pack()
    grp = bpy.data.node_groups.get("glTF Material Output") or bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    if not any(i.name == "Occlusion" for i in grp.interface.items_tree):
        grp.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    for m in static_mats:
        nt = m.node_tree
        uv_n = nt.nodes.new("ShaderNodeUVMap"); uv_n.uv_map = "UVMap_GI"
        tx_n = nt.nodes.new("ShaderNodeTexImage"); tx_n.image = dummy
        gp_n = nt.nodes.new("ShaderNodeGroup"); gp_n.node_tree = grp
        nt.links.new(uv_n.outputs["UV"], tx_n.inputs["Vector"])
        nt.links.new(tx_n.outputs["Color"], gp_n.inputs["Occlusion"])

    for o in static_meshes:
        o.data.uv_layers.active_index = 0
        o.data.uv_layers[0].active_render = True

    # Cap large textures cleanly to 1024 so assets/konbini.glb stays super fast on mobile (~3-5 MB!)
    bpy.data.images.remove(lm_img)
    for im in bpy.data.images:
        if im.name == "_UV2_Keep_Dummy" or im.size[0] == 0:
            continue
        if im.size[0] > 1024 or im.size[1] > 1024:
            im.scale(min(1024, im.size[0]), min(1024, im.size[1]))
            im.pack()

    bpy.ops.wm.save_as_mainfile(filepath=str(REPO / "raw/plateau_2025/konbini_gta6_gi.blend"))

    # Export Draco + WebP assets/konbini.glb!
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        export_yup=True,
        export_apply=False,  # Preserve Konbini_Door_L / Konbini_Door_R node pivots!
        export_lights=False,
        export_image_format="WEBP",
        export_image_quality=82,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print(f"=== Exported GTA6 Konbini GLB: {OUT_GLB} ({OUT_GLB.stat().st_size / 1048576:.2f} MB) in {time.time() - t0:.1f}s ===")


if __name__ == "__main__":
    main()
