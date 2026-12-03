#!/usr/bin/env python3
"""Optimize PLATEAU Shimokitazawa materials for rainy sunset HDR, bake Cycles Metal GPU AO:
  1. Vertex Color AO (`COLOR_0`) on Core + Skyline buildings (silky alley-to-roof gradient,
     zero UV seam bleed, works seamlessly with 4K PLATEAU aerial textures in Three.js!)
  2. Planar 1024x1024 Contact Shadow AO (`AO_Ground_Contact`) on Terrain + Roads + Sidewalks
     wired to glTF native `Occlusion` channel.
Then add subtle dusk streetlamp accents along core roads and export Draco+WebP `assets/district.glb`.
"""

import time
from pathlib import Path

import bmesh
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
    """Replace every material slot in-place WITHOUT clearing slots so per-polygon
    material_index assignments (e.g. 4K facade atlas vs untextured roof) are 100% preserved!
    """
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
    """Multiply Vertex Color AO into Base Color so glTF exporter exports COLOR_0
    cleanly AND Blender viewport shows the baked building AO live!
    """
    nt = mat.node_tree
    bsdf = get_bsdf(mat)
    # Avoid double-wiring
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
        nt.links.new(src_socket, mix.inputs[6])  # A
    else:
        mix.inputs[6].default_value = tuple(bc_in.default_value)

    nt.links.new(vcol.outputs["Color"], mix.inputs[7])  # B
    nt.links.new(mix.outputs[2], bc_in)  # Result -> Base Color


def attach_ao_to_material(mat, ao_img, uv_layer_name):
    """Wire baked planar ground AO image into Blender's glTF Material Output -> Occlusion."""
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


def add_planar_uv(obj, uv_name="UVMap_GroundAO", half_span=280.0):
    me = obj.data
    uv_layer = me.uv_layers.get(uv_name) or me.uv_layers.new(name=uv_name)
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            u = max(0.0, min(1.0, (v.x + half_span) / (2.0 * half_span)))
            w = max(0.0, min(1.0, (v.y + half_span) / (2.0 * half_span)))
            uv_layer.data[li].uv = (u, w)
    return uv_layer


def join_objects(objs, new_name):
    if not objs:
        return None
    if len(objs) == 1:
        objs[0].name = new_name
        return objs[0]
    bm = bmesh.new()
    for o in objs:
        bm.from_mesh(o.data)
    mesh = bpy.data.meshes.new(new_name)
    bm.to_mesh(mesh)
    bm.free()
    if objs[0].data.materials:
        mesh.materials.append(objs[0].data.materials[0])
    target_col = objs[0].users_collection[0] if objs[0].users_collection else bpy.context.scene.collection
    merged = bpy.data.objects.new(new_name, mesh)
    target_col.objects.link(merged)
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    return merged


def bake_vertex_ao(objs, attr_name="AO_Color", ao_dist=16.0, min_ao=0.40, gamma=1.15):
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

    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.bake(type="EMIT", pass_filter={"EMIT"})

    restore_materials_inplace(objs, saved)
    bpy.data.materials.remove(temp_mat)

    for o in objs:
        for m in o.data.materials:
            if m:
                wire_vertex_color_into_material(m, attr_name=attr_name)
    print(f"Baked Vertex Color AO ({attr_name}) for {len(objs)} building meshes in {time.time() - t0:.1f}s")


def bake_ground_ao(objs, img_name="AO_Ground_Contact", size=1024, uv_name="UVMap_GroundAO"):
    t0 = time.time()
    scene = bpy.context.scene
    scene.render.bake.target = "IMAGE_TEXTURES"

    for o in objs:
        uv_layer = add_planar_uv(o, uv_name=uv_name, half_span=280.0)
        o.data.uv_layers.active = uv_layer

    # Reuse already-baked 256-spp ground AO if present, otherwise bake fast with Metal!
    out_file = BAKE_DIR / f"{img_name}.png"
    old_img = bpy.data.images.get(img_name)
    if old_img:
        bpy.data.images.remove(old_img)

    if out_file.exists():
        ao_img = bpy.data.images.load(str(out_file))
        ao_img.name = img_name
        ao_img.colorspace_settings.name = "Non-Color"
        ao_img.pack()
        print(f"Loaded existing high-quality {out_file.name} ({ao_img.size[0]}x{ao_img.size[1]})")
    else:
        ao_img = bpy.data.images.new(img_name, width=size, height=size, alpha=False)
        ao_img.colorspace_settings.name = "Non-Color"
        temp_mat = make_ao_bake_material(img=ao_img, ao_dist=12.0, min_ao=0.25, gamma=1.25)
        saved = swap_materials_inplace(objs, temp_mat)

        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.bake(type="EMIT", pass_filter={"EMIT"}, use_clear=True, margin=4)

        ao_img.filepath_raw = str(out_file)
        ao_img.file_format = "PNG"
        ao_img.save()
        ao_img.pack()

        restore_materials_inplace(objs, saved)
        bpy.data.materials.remove(temp_mat)
        print(f"Baked {img_name} ({size}x{size}) in {time.time() - t0:.1f}s")

    for o in objs:
        for m in o.data.materials:
            if m:
                attach_ao_to_material(m, ao_img, uv_name)


def add_dusk_streetlamps(road_obj, core_half=128.0, spacing=22.0):
    old = bpy.data.objects.get("Dusk_Streetlamps")
    if old:
        bpy.data.objects.remove(old, do_unlink=True)

    pts = []
    min_d2 = spacing * spacing
    me = road_obj.data
    for poly in me.polygons:
        c = poly.center
        if abs(c.x) > core_half or abs(c.y) > core_half:
            continue
        if poly.area < 6.0:
            continue
        if all((c.x - px) ** 2 + (c.y - py) ** 2 > min_d2 for px, py, _ in pts):
            pts.append((c.x, c.y, c.z))

    if not pts:
        return

    mat_pole = bpy.data.materials.get("Mat_Lamp_Pole") or bpy.data.materials.new("Mat_Lamp_Pole")
    mat_pole.use_nodes = True
    bsdf_p = get_bsdf(mat_pole)
    bsdf_p.inputs["Base Color"].default_value = (0.12, 0.13, 0.15, 1.0)
    bsdf_p.inputs["Roughness"].default_value = 0.45
    bsdf_p.inputs["Metallic"].default_value = 0.6

    mat_glow = bpy.data.materials.get("Mat_Lamp_WarmGlow") or bpy.data.materials.new("Mat_Lamp_WarmGlow")
    mat_glow.use_nodes = True
    bsdf_g = get_bsdf(mat_glow)
    bsdf_g.inputs["Base Color"].default_value = (1.0, 0.86, 0.62, 1.0)
    bsdf_g.inputs["Roughness"].default_value = 0.2
    bsdf_g.inputs["Emission Color"].default_value = (1.0, 0.72, 0.34, 1.0)
    bsdf_g.inputs["Emission Strength"].default_value = 3.2

    bm = bmesh.new()
    for x, y, z in pts:
        pole = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.09, radius2=0.06, depth=4.6)
        bmesh.ops.translate(bm, vec=(x, y, z + 2.3), verts=pole["verts"])
        for v in pole["verts"]:
            for f in v.link_faces:
                f.material_index = 0
        globe = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.30)
        bmesh.ops.translate(bm, vec=(x, y, z + 4.75), verts=globe["verts"])
        for v in globe["verts"]:
            for f in v.link_faces:
                f.material_index = 1

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Dusk_Streetlamps")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat_pole)
    mesh.materials.append(mat_glow)
    obj = bpy.data.objects.new("Dusk_Streetlamps", mesh)
    col = bpy.data.collections.get("Environment") or bpy.context.scene.collection
    col.objects.link(obj)
    print(f"Added {len(pts)} dusk streetlamps along core Shimokitazawa roads")


def main():
    # 1. Batch Skyline objects into one draw call
    sky_col = bpy.data.collections.get("PLATEAU_Skyline")
    if sky_col:
        sky_objs = [o for o in sky_col.objects if o.type == "MESH"]
        if len(sky_objs) > 1:
            join_objects(sky_objs, "Buildings_Skyline_PLATEAU")

    # 2. Tune rain-slicked dusk PBR materials
    mat_road = bpy.data.materials.get("Mat_Road_WetAsphalt")
    if mat_road:
        bsdf = get_bsdf(mat_road)
        bsdf.inputs["Base Color"].default_value = (0.032, 0.036, 0.045, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.12
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.72

    mat_terr = bpy.data.materials.get("Mat_Terrain_Urban")
    if mat_terr:
        bsdf = get_bsdf(mat_terr)
        bsdf.inputs["Base Color"].default_value = (0.065, 0.066, 0.074, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.56

    mat_walk = bpy.data.materials.get("Mat_Sidewalk_Damp")
    if mat_walk:
        bsdf = get_bsdf(mat_walk)
        bsdf.inputs["Base Color"].default_value = (0.14, 0.135, 0.13, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.30

    mat_sky = bpy.data.materials.get("Mat_Skyline_Dusk")
    if mat_sky:
        bsdf = get_bsdf(mat_sky)
        bsdf.inputs["Base Color"].default_value = (0.20, 0.17, 0.25, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.90

    # 3. Configure Apple M4 Metal Cycles GPU (2 samples x 16 AO rays = 32 rays/sample in seconds!)
    configure_cycles_metal(samples=2)

    # 4. Bake smooth Vertex Color AO (`COLOR_0`) onto Core + Skyline buildings
    core_col = bpy.data.collections.get("PLATEAU_Core_LOD2")
    core_objs = [o for o in core_col.objects if o.type == "MESH"] if core_col else []
    sky_objs = [o for o in sky_col.objects if o.type == "MESH"] if sky_col else []
    bld_objs = core_objs + sky_objs
    if bld_objs:
        bake_vertex_ao(bld_objs, attr_name="AO_Color", ao_dist=16.0, min_ao=0.40, gamma=1.15)

    # 5. Attach / bake high-res planar Contact Shadow AO onto Terrain + Roads + Sidewalks
    ground_names = ["Terrain_Shimokitazawa", "Roads_PLATEAU_Wet", "Sidewalks_PLATEAU"]
    ground_objs = [bpy.data.objects[n] for n in ground_names if n in bpy.data.objects]
    if ground_objs:
        bake_ground_ao(ground_objs, img_name="AO_Ground_Contact", size=1024, uv_name="UVMap_GroundAO")

    # 6. Scatter subtle dusk streetlamps along core roads
    road_obj = bpy.data.objects.get("Roads_PLATEAU_Wet")
    if road_obj:
        add_dusk_streetlamps(road_obj, core_half=128.0, spacing=22.0)

    # 7. Export Draco + WebP GLB (with vertex colors + 4K/2K PLATEAU WebP textures + ground AO!)
    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    t_exp = time.time()
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_vertex_color="MATERIAL",
        export_image_format="WEBP",
        export_image_quality=80,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    size_mb = OUT_GLB.stat().st_size / (1024 * 1024)
    print(f"=== Exported {OUT_GLB} ({size_mb:.2f} MB) in {time.time() - t_exp:.1f}s ===")


if __name__ == "__main__":
    main()
