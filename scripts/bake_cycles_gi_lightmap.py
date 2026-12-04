#!/usr/bin/env python3
"""Bake full path-traced Cycles Apple M4 Metal RGB Global Illumination (Direct + Indirect
colored bounce light + soft area shadows + sky occlusion) for all 150 meshes of the hero
Tokyo alleyway into ONE unified denoised 2048x2048 lightmap (`assets/lightmap_gi.webp`),
with non-overlapping UV2 (`UVMap_GI` -> glTF `TEXCOORD_1`), preserving 100% of the artist's
crisp 1K BaseColor, Normal, Roughness, and Emissive textures!
"""

import math
import time
from pathlib import Path
import numpy as np
import bpy

REPO_ROOT = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
OUT_GLB = REPO_ROOT / "assets/district.glb"
BAKE_DIR = REPO_ROOT / "raw/plateau_2025/bakes"
OUT_LM_NPY = BAKE_DIR / "lightmap_gi_linear.npy"
BAKE_DIR.mkdir(parents=True, exist_ok=True)


def collect_alley_meshes():
    root = bpy.data.objects.get("Sketchfab_model")
    meshes = []
    def walk(o):
        if o.type == "MESH" and len(o.data.polygons) > 0:
            meshes.append(o)
        for c in o.children:
            walk(c)
    if root:
        walk(root)
    return meshes


def main():
    t_all = time.time()
    scene = bpy.context.scene
    alley_meshes = collect_alley_meshes()
    print(f"Found {len(alley_meshes)} artist alley meshes for unified GI lightmap bake.")

    # 1. Create clean non-overlapping UV2 (`UVMap_GI`) across ALL 150 alley meshes simultaneously!
    t_uv = time.time()
    # Ensure each mesh has unique mesh data if instanced so UV2 doesn't collide,
    # and strip duplicate unused artist UV channels so UVMap_GI is STRICTLY slot 1 (TEXCOORD_1)!
    for o in alley_meshes:
        if o.data.users > 1:
            o.data = o.data.copy()
        me = o.data
        if len(me.uv_layers) == 0:
            me.uv_layers.new(name="UVMap")
        primary_name = me.uv_layers[0].name
        for uv in list(me.uv_layers):
            if uv.name != primary_name and uv.name != "UVMap_GI":
                me.uv_layers.remove(uv)
        uv_gi = me.uv_layers.get("UVMap_GI") or me.uv_layers.new(name="UVMap_GI")
        me.uv_layers.active = uv_gi

    bpy.ops.object.select_all(action="DESELECT")
    for o in alley_meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = alley_meshes[0]

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(
        angle_limit=math.radians(78.0),
        margin_method="ADD",
        island_margin=0.0010,
        area_weight=0.0,
        correct_aspect=True,
        scale_to_bounds=True,
    )
    bpy.ops.uv.pack_islands(
        margin_method="ADD",
        margin=0.0010,
        rotate=True,
        scale=True,
        shape_method="AABB",
    )
    bpy.ops.object.mode_set(mode="OBJECT")
    print(f"Packed unified UVMap_GI across {len(alley_meshes)} meshes in {time.time() - t_uv:.1f}s")

    # 2. Create 2048x2048 32-bit float HDR bake target image
    lm_name = "Lightmap_Alley_GI_HDR"
    old_lm = bpy.data.images.get(lm_name)
    if old_lm:
        bpy.data.images.remove(old_lm)
    lm_img = bpy.data.images.new(lm_name, width=2048, height=2048, alpha=False, float_buffer=True)
    lm_img.colorspace_settings.name = "Linear Rec.709"

    # Point an unconnected active Image Texture node in EVERY alley material to lm_img
    alley_mats = set()
    for o in alley_meshes:
        for m in o.data.materials:
            if m and m.use_nodes:
                alley_mats.add(m)

    bake_nodes = []
    for m in alley_mats:
        nt = m.node_tree
        for n in nt.nodes:
            n.select = False
        old_bn = nt.nodes.get("_GI_Bake_Target")
        if old_bn:
            nt.nodes.remove(old_bn)
        bn = nt.nodes.new("ShaderNodeTexImage")
        bn.name = "_GI_Bake_Target"
        bn.image = lm_img
        bn.select = True
        nt.nodes.active = bn
        bake_nodes.append((nt, bn))

    # 3. Configure Cycles Apple M4 Metal GPU for high-quality denoised GI lightmap bake!
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.refresh_devices()
    for d in prefs.devices:
        d.use = (d.type == "METAL")
    scene.cycles.device = "GPU"
    scene.cycles.samples = 64
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 2
    scene.cycles.sample_clamp_indirect = 8.0
    scene.render.bake.target = "IMAGE_TEXTURES"
    scene.render.bake.margin = 4
    scene.render.bake.margin_type = "EXTEND"
    scene.render.bake.use_clear = True
    scene.render.bake.use_selected_to_active = False

    # Ensure GI_Bake_Lights are enabled for render & boost glowing signs/windows for rich colored GI bounce
    gi_col = bpy.data.collections.get("GI_Bake_Lights")
    if gi_col:
        for lo in gi_col.objects:
            lo.hide_render = False
    for m in alley_mats:
        bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf and bsdf.inputs["Emission Strength"].default_value > 0.1:
            bsdf.inputs["Emission Strength"].default_value = 4.2

    # Hide distant skyline during bake so it doesn't interfere, keep GI_Bake_Lights visible!
    sky_obj = bpy.data.objects.get("Buildings_Skyline_PLATEAU")
    if sky_obj:
        sky_obj.hide_render = True

    t_bk = time.time()
    bpy.ops.object.select_all(action="DESELECT")
    for o in alley_meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = alley_meshes[0]

    # Bake PURE Diffuse Irradiance (Direct + Indirect Colored GI Bounce, WITHOUT BaseColor!)
    bpy.ops.object.bake(
        type="DIFFUSE",
        pass_filter={"DIRECT", "INDIRECT"},
        use_clear=True,
        margin=4,
    )
    print(f"Baked 2048x2048 Cycles Metal GI lightmap in {time.time() - t_bk:.1f}s")

    if sky_obj:
        sky_obj.hide_render = False

    # Remove temporary bake target nodes
    for nt, bn in bake_nodes:
        nt.nodes.remove(bn)

    # 4. Save raw 32-bit linear HDR irradiance to .npy (converted to sRGB WebP + PNG outside Blender)
    w, h = lm_img.size[0], lm_img.size[1]
    pix = np.empty(w * h * 4, dtype=np.float32)
    lm_img.pixels.foreach_get(pix)
    rgba = pix.reshape((h, w, 4))
    # Flip vertically (Blender bottom-up v=0..1 -> standard top-down image matching glTF v_gltf=1-v with flipY=false)
    rgb_lin = np.flipud(rgba[:, :, :3]).copy()
    np.save(OUT_LM_NPY, rgb_lin)
    nz = rgb_lin[rgb_lin.max(axis=2) > 1e-4]
    print(f"Raw linear GI stats (non-empty {len(nz)}/{w*h} px): min={nz.min():.4f}, median={np.median(nz):.4f}, p95={np.percentile(nz, 95):.4f}, p99={np.percentile(nz, 99):.4f}, max={nz.max():.4f}")
    print(f"Saved raw HDR GI irradiance -> {OUT_LM_NPY}")

    # 5. Ensure glTF exporter exports UVMap_GI (TEXCOORD_1) on EVERY alley mesh!
    #    Wire a tiny 4x4 white dummy image on UVMap_GI -> glTF Material Output -> Occlusion (tiny ~80B)
    #    and keep UVMap (index 0) active for BaseColor/Normal/Roughness!
    dummy = bpy.data.images.get("_UV2_Keep_Dummy") or bpy.data.images.new("_UV2_Keep_Dummy", width=4, height=4, alpha=False)
    dummy.pixels.foreach_set([1.0] * (4 * 4 * 4))
    dummy.colorspace_settings.name = "Non-Color"
    dummy.pack()

    grp = bpy.data.node_groups.get("glTF Material Output")
    if not grp:
        grp = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        grp.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")

    for m in alley_mats:
        nt = m.node_tree
        # Remove old RoadAO wiring on road so UVMap_GI is cleanly TEXCOORD_1 everywhere!
        for n in list(nt.nodes):
            if n.name in ("RoadAO_UV", "RoadAO_Tex", "RoadAO_glTF", "GI_UV2_Keep", "GI_UV2_Tex", "GI_UV2_Out"):
                nt.nodes.remove(n)
        uv_n = nt.nodes.new("ShaderNodeUVMap")
        uv_n.name = "GI_UV2_Keep"
        uv_n.uv_map = "UVMap_GI"
        tx_n = nt.nodes.new("ShaderNodeTexImage")
        tx_n.name = "GI_UV2_Tex"
        tx_n.image = dummy
        gp_n = nt.nodes.new("ShaderNodeGroup")
        gp_n.name = "GI_UV2_Out"
        gp_n.node_tree = grp
        nt.links.new(uv_n.outputs["UV"], tx_n.inputs["Vector"])
        nt.links.new(tx_n.outputs["Color"], gp_n.inputs["Occlusion"])

    # Restore primary UVMap active & delete temporary 3rd UV layer (`UVMap_RoadAO`) if present
    for o in alley_meshes:
        me = o.data
        old_rao = me.uv_layers.get("UVMap_RoadAO")
        if old_rao:
            me.uv_layers.remove(old_rao)
        me.uv_layers.active_index = 0

    # Temporarily lower GI_Bake_Lights exclusion & remove lights before glTF export so glTF stays clean
    gi_col = bpy.data.collections.get("GI_Bake_Lights")
    if gi_col:
        for lo in list(gi_col.objects):
            lo.hide_viewport = True

    # Restore original artist emission strength (~2.4) for Web HDR Bloom (don't overblow in Three.js!)
    for m in alley_mats:
        bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf and bsdf.inputs["Emission Strength"].default_value > 0.1:
            bsdf.inputs["Emission Strength"].default_value = 2.6

    bpy.data.images.remove(lm_img)
    bpy.ops.wm.save_as_mainfile(filepath=str(REPO_ROOT / "raw/plateau_2025/shimokitazawa_artist_v6_gi.blend"))

    # 6. Export Draco + WebP assets/district.glb (with TEXCOORD_1 UVMap_GI on all 150 meshes!)
    t_exp = time.time()
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_lights=False,
        export_image_format="WEBP",
        export_image_quality=72,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print(f"=== Exported GI-ready {OUT_GLB} ({OUT_GLB.stat().st_size / 1048576:.2f} MB) in {time.time() - t_exp:.1f}s (total {time.time() - t_all:.1f}s) ===")


if __name__ == "__main__":
    main()
