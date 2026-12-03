#!/usr/bin/env python3
"""Bake Apple M4 Metal Cycles GPU Ambient Occlusion for Shimokitazawa PLATEAU LOD2 v2:
  1. Vertex Color AO (`COLOR_0`) on Core + Skyline buildings & Keio Viaduct (zero UV bleed,
     silky alley-to-roof depth shading, multiplies cleanly with crisp PBR facade textures!)
  2. Fresh 1024x1024 Planar Ground Contact Shadow AO (`AO_Ground_Contact`) on Ground_Base,
     Roads_PLATEAU_Wet & Sidewalks_PLATEAU wired to glTF native `occlusionTexture` (TEXCOORD_1).
Then export Draco + WebP `assets/district.glb` and save working `.blend` to `raw/`.
"""

import time
from pathlib import Path

import bpy

REPO_ROOT = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
OUT_GLB = REPO_ROOT / "assets/district.glb"
BAKE_DIR = REPO_ROOT / "raw/plateau_2025/bakes"
BAKE_DIR.mkdir(parents=True, exist_ok=True)


def get_bsdf(mat):
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        nt.nodes.clear()
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(bsdf.outputs[0], out.inputs[0])
    return bsdf


def get_or_create_gltf_output_group():
    grp = bpy.data.node_groups.get("glTF Material Output")
    if not grp:
        grp = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        grp.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return grp


def configure_cycles_metal(samples=2):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.refresh_devices()
    for d in prefs.devices:
        d.use = (d.type == "METAL")
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 0
    scene.render.bake.margin = 4
    scene.render.bake.margin_type = "ADJACENT_FACES"
    scene.render.bake.use_clear = True
    scene.render.bake.use_selected_to_active = False


def make_ao_bake_material(img=None, ao_dist=14.0, min_ao=0.38, gamma=1.15):
    mat = bpy.data.materials.new("_Temp_AO_Baker")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 16
    ao.only_local = False
    ao.inputs["Distance"].default_value = ao_dist

    pow_node = nt.nodes.new("ShaderNodeMath")
    pow_node.operation = "POWER"
    pow_node.inputs[1].default_value = gamma

    map_r = nt.nodes.new("ShaderNodeMapRange")
    map_r.clamp = True
    map_r.inputs["From Min"].default_value = 0.0
    map_r.inputs["From Max"].default_value = 1.0
    map_r.inputs["To Min"].default_value = min_ao
    map_r.inputs["To Max"].default_value = 1.0

    emis = nt.nodes.new("ShaderNodeEmission")
    out = nt.nodes.new("ShaderNodeOutputMaterial")

    if img is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        tex.select = True
        nt.nodes.active = tex

    nt.links.new(ao.outputs["AO"], pow_node.inputs[0])
    nt.links.new(pow_node.outputs[0], map_r.inputs["Value"])
    nt.links.new(map_r.outputs["Result"], emis.inputs["Color"])
    nt.links.new(emis.outputs["Emission"], out.inputs["Surface"])
    return mat


def swap_materials_inplace(objs, temp_mat):
    saved = {}
    for o in objs:
        mats = [o.data.materials[i] for i in range(len(o.data.materials))]
        saved[o.name] = mats
        if len(o.data.materials) == 0:
            o.data.materials.append(temp_mat)
        else:
            for i in range(len(o.data.materials)):
                o.data.materials[i] = temp_mat
    return saved


def restore_materials_inplace(objs, saved):
    for o in objs:
        orig = saved[o.name]
        if len(orig) == 0:
            o.data.materials.clear()
        else:
            for i, m in enumerate(orig):
                o.data.materials[i] = m


def wire_vertex_color_into_material(mat, attr_name="AO_Color"):
    nt = mat.node_tree
    bsdf = get_bsdf(mat)
    if nt.nodes.get("AO_VCol_Attr"):
        return

    bc_in = bsdf.inputs["Base Color"]
    vcol = nt.nodes.new("ShaderNodeAttribute")
    vcol.name = "AO_VCol_Attr"
    vcol.attribute_name = attr_name

    mix = nt.nodes.new("ShaderNodeMix")
    mix.name = "AO_VCol_Mix"
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0

    if bc_in.is_linked:
        src_socket = bc_in.links[0].from_socket
        nt.links.remove(bc_in.links[0])
        nt.links.new(src_socket, mix.inputs[6])
    else:
        mix.inputs[6].default_value = tuple(bc_in.default_value)

    nt.links.new(vcol.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bc_in)


def attach_ao_to_material(mat, ao_img, uv_layer_name):
    nt = mat.node_tree
    gltf_grp = get_or_create_gltf_output_group()

    for n in list(nt.nodes):
        if n.name in ("AO_UVMap", "AO_TexImage", "AO_glTF_Output"):
            nt.nodes.remove(n)

    uv_node = nt.nodes.new("ShaderNodeUVMap")
    uv_node.name = "AO_UVMap"
    uv_node.uv_map = uv_layer_name

    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.name = "AO_TexImage"
    tex_node.image = ao_img
    tex_node.image.colorspace_settings.name = "Non-Color"

    out_grp = nt.nodes.new("ShaderNodeGroup")
    out_grp.name = "AO_glTF_Output"
    out_grp.node_tree = gltf_grp

    nt.links.new(uv_node.outputs["UV"], tex_node.inputs["Vector"])
    nt.links.new(tex_node.outputs["Color"], out_grp.inputs["Occlusion"])


def add_planar_uv(obj, uv_name="UVMap_GroundAO", half_span=260.0):
    me = obj.data
    if len(me.uv_layers) == 0:
        me.uv_layers.new(name="UVMap")
    uv_layer = me.uv_layers.get(uv_name) or me.uv_layers.new(name=uv_name)
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            u = max(0.0, min(1.0, (v.x + half_span) / (2.0 * half_span)))
            w = max(0.0, min(1.0, (v.y + half_span) / (2.0 * half_span)))
            uv_layer.data[li].uv = (u, w)
    return uv_layer


def bake_vertex_ao(objs, attr_name="AO_Color", ao_dist=15.0, min_ao=0.45, gamma=1.12):
    t0 = time.time()
    scene = bpy.context.scene
    scene.render.bake.target = "VERTEX_COLORS"

    for o in objs:
        me = o.data
        ca = me.color_attributes.get(attr_name)
        if not ca:
            ca = me.color_attributes.new(name=attr_name, type="BYTE_COLOR", domain="CORNER")
        me.color_attributes.active_color = ca
        me.color_attributes.render_color_index = me.color_attributes.find(attr_name)

    temp_mat = make_ao_bake_material(img=None, ao_dist=ao_dist, min_ao=min_ao, gamma=gamma)
    saved = swap_materials_inplace(objs, temp_mat)
    try:
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.bake(type="EMIT", pass_filter={"EMIT"})
    finally:
        restore_materials_inplace(objs, saved)
        bpy.data.materials.remove(temp_mat)

    for o in objs:
        for m in o.data.materials:
            if m and m.name != "Mat_Station_Glow":
                wire_vertex_color_into_material(m, attr_name=attr_name)
    print(f"Baked Vertex Color AO ({attr_name}) for {len(objs)} meshes in {time.time() - t0:.1f}s")


def bake_fresh_ground_ao(objs, img_name="AO_Ground_Contact_v2", size=1024, uv_name="UVMap_GroundAO"):
    t0 = time.time()
    scene = bpy.context.scene
    scene.render.bake.target = "IMAGE_TEXTURES"

    for o in objs:
        uv_layer = add_planar_uv(o, uv_name=uv_name, half_span=260.0)
        o.data.uv_layers.active = uv_layer

    old_img = bpy.data.images.get(img_name)
    if old_img:
        bpy.data.images.remove(old_img)

    ao_img = bpy.data.images.new(img_name, width=size, height=size, alpha=False)
    ao_img.colorspace_settings.name = "Non-Color"
    temp_mat = make_ao_bake_material(img=ao_img, ao_dist=12.0, min_ao=0.30, gamma=1.20)
    saved = swap_materials_inplace(objs, temp_mat)

    # Bake Ground_Base alone (hide Roads/Sidewalks momentarily so they don't cast self-shadows onto Ground_Base!)
    hide_restore = []
    for o in objs:
        if o.name != "Ground_Base":
            hide_restore.append((o, o.hide_render))
            o.hide_render = True

    ground = bpy.data.objects.get("Ground_Base") or objs[0]
    bpy.ops.object.select_all(action="DESELECT")
    ground.select_set(True)
    bpy.context.view_layer.objects.active = ground
    bpy.ops.object.bake(type="EMIT", pass_filter={"EMIT"}, use_clear=True, margin=4)

    for o, prev in hide_restore:
        o.hide_render = prev

    out_file = BAKE_DIR / f"{img_name}.png"
    ao_img.filepath_raw = str(out_file)
    ao_img.file_format = "PNG"
    ao_img.save()
    ao_img.pack()

    restore_materials_inplace(objs, saved)
    bpy.data.materials.remove(temp_mat)

    for o in objs:
        o.data.uv_layers.active_index = 0
        for m in o.data.materials:
            if m:
                attach_ao_to_material(m, ao_img, uv_name)

    print(f"Baked fresh {img_name} ({size}x{size}) in {time.time() - t0:.1f}s")


def main():
    configure_cycles_metal(samples=2)

    # 1. Bake Vertex Color AO on Buildings + Viaduct
    bld_names = ["Buildings_Core_LOD2", "Buildings_Skyline_PLATEAU", "Railway_Viaduct_Keio"]
    bld_objs = [bpy.data.objects[n] for n in bld_names if n in bpy.data.objects]
    if bld_objs:
        bake_vertex_ao(bld_objs, attr_name="AO_Color", ao_dist=15.0, min_ao=0.45, gamma=1.12)

    # 2. Bake fresh Ground Contact Shadow AO aligned to our new Z=0.0 layout!
    ground_names = ["Ground_Base", "Roads_PLATEAU_Wet", "Sidewalks_PLATEAU"]
    ground_objs = [bpy.data.objects[n] for n in ground_names if n in bpy.data.objects]
    if ground_objs:
        bake_fresh_ground_ao(ground_objs, img_name="AO_Ground_Contact_v2", size=1024, uv_name="UVMap_GroundAO")

    # 3. Save local editable .blend inside gitignored raw/
    blend_out = REPO_ROOT / "raw/plateau_2025/shimokitazawa_plateau_v2.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_out))
    print(f"Saved {blend_out}")

    # 4. Export Draco + WebP GLB!
    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    t_exp = time.time()
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_vertex_color="MATERIAL",
        export_image_format="WEBP",
        export_image_quality=76,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    size_mb = OUT_GLB.stat().st_size / (1024 * 1024)
    print(f"=== Exported {OUT_GLB} ({size_mb:.2f} MB) in {time.time() - t_exp:.1f}s ===")


if __name__ == "__main__":
    main()
