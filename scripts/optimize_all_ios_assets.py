#!/usr/bin/env python3
"""Master iOS-safe optimization pass for all GLB assets:
1. district.glb: 1024 BaseColor/Emissive + 512 Normal/Roughness (WebP 84) -> cuts iOS VRAM 1128MB -> ~215MB
2. konbini.glb + konbini_gi.webp: clean architectural-only GI lightmap (ZERO jagged triangles on shelves!)
   + smart product texture sizing -> cuts iOS VRAM 360MB -> ~28MB
3. hero_male.glb, clerk.glb, hero_female.glb: crisp 1024/512 textures -> cuts avatar VRAM 169MB -> ~28MB
"""

import math
import sys
import time
from pathlib import Path
import numpy as np
import bpy

REPO = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
MODE = sys.argv[-1]


def optimize_district():
    bpy.ops.wm.open_mainfile(filepath=str(REPO / "raw/plateau_2025/shimokitazawa_artist_v7_2k_gi.blend"))
    for im in bpy.data.images:
        if im.name == "_UV2_Keep_Dummy" or im.size[0] == 0:
            continue
        nl = im.name.lower()
        target = 1024 if ("basecolor" in nl or "emissive" in nl) else 512
        if im.size[0] > target or im.size[1] > target:
            im.scale(min(target, im.size[0]), min(target, im.size[1]))
            im.pack()
    out = REPO / "assets/district.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_lights=False,
        export_image_format="WEBP",
        export_image_quality=84,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print(f"[district] Exported iOS-safe {out.name}: {out.stat().st_size / 1048576:.2f} MB")


def optimize_konbini():
    bpy.ops.wm.open_mainfile(filepath=str(REPO / "raw/plateau_2025/konbini_gta6_gi.blend"))
    scene = bpy.context.scene

    # 1. Fix MenuBoard landscape aspect ratio cleanly
    mb = bpy.data.objects.get("Konbini_MenuBoard")
    if mb:
        mb.scale = (1.0, 2.30, 0.49)
        bpy.context.view_layer.objects.active = mb
        mb.select_set(True)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        mb.location.z = 2.02

    # 2. Remove old GI Occlusion wiring & UVMap_GI from ALL meshes first so props have ZERO jagged lightmap artifacts!
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        nt = m.node_tree
        for n in list(nt.nodes):
            if n.type == "GROUP" and n.node_tree and n.node_tree.name == "glTF Material Output":
                nt.nodes.remove(n)
            elif n.type == "TEX_IMAGE" and n.image and n.image.name == "_UV2_Keep_Dummy":
                nt.nodes.remove(n)
            elif n.type == "UVMAP" and n.uv_map == "UVMap_GI":
                nt.nodes.remove(n)
    for o in bpy.data.objects:
        if o.type == "MESH":
            uv_gi = o.data.uv_layers.get("UVMap_GI")
            if uv_gi:
                o.data.uv_layers.remove(uv_gi)

    # 3. Bake clean 512x512 Cycles Metal GI STRICTLY onto the clean architectural room shell!
    #    (Floor, walls, ceiling, counter, wainscot, sidewalk — 14 clean quad meshes = ZERO blotches!)
    arch_prefixes = (
        "Konbini_Floor", "Konbini_Wall_", "Konbini_Ceiling", "Konbini_Counter_",
        "Konbini_Sidewalk", "Konbini_Roof", "Konbini_EntryMat",
    )
    arch_meshes = [
        o for o in bpy.data.objects
        if o.type == "MESH" and o.name.startswith(arch_prefixes) and len(o.data.polygons) > 0
    ]
    print(f"[konbini] Baking clean architectural GI across {len(arch_meshes)} quad shell meshes...")

    for o in arch_meshes:
        if o.data.users > 1:
            o.data = o.data.copy()
        me = o.data
        if len(me.uv_layers) == 0:
            me.uv_layers.new(name="UVMap")
        primary = me.uv_layers[0].name
        for uv in list(me.uv_layers):
            if uv.name != primary:
                me.uv_layers.remove(uv)
        uv_gi = me.uv_layers.new(name="UVMap_GI")
        me.uv_layers.active = uv_gi

    bpy.ops.object.select_all(action="DESELECT")
    for o in arch_meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = arch_meshes[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), margin_method="ADD", island_margin=0.008, correct_aspect=True, scale_to_bounds=True)
    bpy.ops.uv.pack_islands(margin_method="ADD", margin=0.008, rotate=True, scale=True, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")

    lm_img = bpy.data.images.new("Konbini_Arch_GI", width=512, height=512, alpha=False, float_buffer=True)
    lm_img.colorspace_settings.name = "Linear Rec.709"

    arch_mats = {m for o in arch_meshes for m in o.data.materials if m and m.use_nodes}
    bake_nodes = []
    for m in arch_mats:
        nt = m.node_tree
        for n in nt.nodes: n.select = False
        bn = nt.nodes.new("ShaderNodeTexImage")
        bn.image = lm_img
        bn.select = True
        nt.nodes.active = bn
        bake_nodes.append((nt, bn))

    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.refresh_devices()
    for d in prefs.devices: d.use = (d.type == "METAL")
    scene.cycles.device = "GPU"
    scene.cycles.samples = 64
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.render.bake.target = "IMAGE_TEXTURES"
    scene.render.bake.margin = 6
    scene.render.bake.margin_type = "EXTEND"

    t0 = time.time()
    bpy.ops.object.select_all(action="DESELECT")
    for o in arch_meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = arch_meshes[0]
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=6)
    print(f"[konbini] Baked 512x512 clean architectural GI in {time.time()-t0:.1f}s")

    for nt, bn in bake_nodes:
        nt.nodes.remove(bn)

    pix = np.empty(512 * 512 * 4, dtype=np.float32)
    lm_img.pixels.foreach_get(pix)
    rgb_lin = np.flipud(pix.reshape((512, 512, 4))[:, :, :3]).copy()
    np.save(REPO / "raw/plateau_2025/bakes/konbini_gi_linear.npy", rgb_lin)
    bpy.data.images.remove(lm_img)

    # Wire 4x4 dummy ONLY on arch_mats to export TEXCOORD_1 strictly on architectural meshes
    dummy = bpy.data.images.get("_UV2_Keep_Dummy") or bpy.data.images.new("_UV2_Keep_Dummy", width=4, height=4, alpha=False)
    dummy.pixels.foreach_set([1.0] * 64)
    dummy.colorspace_settings.name = "Non-Color"
    dummy.pack()
    grp = bpy.data.node_groups.get("glTF Material Output") or bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    if not any(i.name == "Occlusion" for i in grp.interface.items_tree):
        grp.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    for m in arch_mats:
        nt = m.node_tree
        uv_n = nt.nodes.new("ShaderNodeUVMap"); uv_n.uv_map = "UVMap_GI"
        tx_n = nt.nodes.new("ShaderNodeTexImage"); tx_n.image = dummy
        gp_n = nt.nodes.new("ShaderNodeGroup"); gp_n.node_tree = grp
        nt.links.new(uv_n.outputs["UV"], tx_n.inputs["Vector"])
        nt.links.new(tx_n.outputs["Color"], gp_n.inputs["Occlusion"])

    for o in arch_meshes:
        o.data.uv_layers.active_index = 0
        o.data.uv_layers[0].active_render = True

    # 4. Smart iOS texture sizing for Konbini (keeps floor/facade/sign/menu crisp at 1024; small jar/tin/snack labels at 256-512!)
    for im in bpy.data.images:
        if im.name == "_UV2_Keep_Dummy" or im.size[0] == 0:
            continue
        nl = im.name.lower()
        if any(k in nl for k in ("fascia", "menu", "marble_tiles_diff", "concrete_tile_facade_diff", "supermarket_drinks_shelf_basecolor", "supermarket_chips_shelf_basecolor")):
            target = 1024
        elif any(k in nl for k in ("marble_tiles", "concrete_tile", "supermarket_", "cola", "fridge", "register")):
            target = 512
        else:
            # Tiny peanut butter, jam, chocolate spread, tin can labels (5cm wide in 3D!)
            target = 256
        if im.size[0] > target or im.size[1] > target:
            im.scale(min(target, im.size[0]), min(target, im.size[1]))
            im.pack()

    out = REPO / "assets/konbini.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_lights=False,
        export_image_format="WEBP",
        export_image_quality=82,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print(f"[konbini] Exported iOS-safe clean {out.name}: {out.stat().st_size / 1048576:.2f} MB")


def optimize_glb_textures(glb_name, base_sz=1024, sec_sz=256):
    path = REPO / "assets" / glb_name
    bpy.ops.wm.read_homefile(use_empty=True)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    for im in bpy.data.images:
        if im.size[0] == 0:
            continue
        nl = im.name.lower()
        is_primary = any(k in nl for k in ("diffuse", "basecolor", "hair", "body", "head", "shorts", "camisole", "shoes", "mat")) and not any(k in nl for k in ("normal", "rough", "spec", "eye", "teeth", "tongue", "nail"))
        target = base_sz if is_primary else sec_sz
        if im.size[0] > target or im.size[1] > target:
            im.scale(min(target, im.size[0]), min(target, im.size[1]))
            im.pack()
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_yup=True,
        export_animations=True,
        export_skins=True,
        export_morph=False,
        export_image_format="WEBP",
        export_image_quality=82,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print(f"[{glb_name}] Re-exported iOS-safe {path.stat().st_size / 1048576:.2f} MB")


if MODE == "district":
    optimize_district()
elif MODE == "konbini":
    optimize_konbini()
elif MODE == "avatars":
    optimize_glb_textures("hero_male.glb", base_sz=1024, sec_sz=512)
    optimize_glb_textures("clerk.glb", base_sz=1024, sec_sz=512)
    optimize_glb_textures("hero_female.glb", base_sz=512, sec_sz=256)
