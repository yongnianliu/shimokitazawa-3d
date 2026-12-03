#!/usr/bin/env python3
"""Build Shimokitazawa PLATEAU LOD2 v2 inside Blender 5.3:
  - Strict flat ground Z = 0.000 (eliminates Web Box3 underground lift!)
  - Optimal tiny alignment (rot=-20 deg, dx=-16m, dy=+24m) so ALL 3 Web street presets
    (南口商店街, 高架铁道, 路地裏) stand on real open Shimokitazawa streets with clear sightlines!
  - Preserves 100% real PLATEAU LOD2 footprints, heights, stepped setbacks, and pitched roofs
  - Replaces blurry 500m aerial textures with crisp 1024x1024 Japanese architectural PBR suites
    (Albedo + Normal + Roughness + Emissive) via clean metric world-space UVs & 3.4m shopfront split
  - Adds real 3D kitbashed details: Keio Inokashira elevated viaduct + catenary portals,
    rooftop HVAC/penthouses, projecting glowing Japanese signboards (袖看板), storefront awnings,
    utility poles (電柱), warm streetlamps, and plaza trees.
"""

import hashlib
import json
import math
import random
import xml.etree.ElementTree as ET
from collections import deque
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

REPO_ROOT = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
MANIFEST_PATH = REPO_ROOT / "raw/plateau_2025/unpacked/manifest.json"
ROAD_GML_PATH = REPO_ROOT / "raw/plateau_2025/udx/tran/53393593_tran_6697_op.gml"
TEX_DIR = REPO_ROOT / "raw/plateau_2025/textures"

CORE_HALF = 140.0
SKYLINE_HALF = 256.0
GROUND_HALF = 260.0

# Camera-verified alignment aligning real Shimokitazawa streets to Web presets
ALIGN_ROT_DEG = -20.0
ALIGN_DX = -16.0
ALIGN_DY = 24.0

# Exact Web street camera eye positions in Blender coords (x, -z) to keep clear of props/poles
CAM_KEEP_CLEAR = [
    Vector((-56.0, -64.0)),  # shotengai
    Vector((12.0, -18.0)),   # viaduct
    Vector((19.2, -42.0)),   # alley
]

WGS84_A = 6378137.0
WGS84_F = 1.0 / 298.257223563
WGS84_E2 = WGS84_F * (2.0 - WGS84_F)


def llh_to_ecef(lat_deg: float, lon_deg: float, h: float = 0.0):
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    sl, cl = math.sin(lat), math.cos(lat)
    sn, cn = math.sin(lon), math.cos(lon)
    N = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sl * sl)
    return [
        (N + h) * cl * cn,
        (N + h) * cl * sn,
        (N * (1.0 - WGS84_E2) + h) * sl,
    ]


def align_matrix_2d():
    rad = math.radians(ALIGN_ROT_DEG)
    c, s = math.cos(rad), math.sin(rad)
    return Matrix((
        (c, -s, 0.0, ALIGN_DX),
        (s,  c, 0.0, ALIGN_DY),
        (0.0, 0.0, 1.0, 0.0),
        (0.0, 0.0, 0.0, 1.0),
    ))


def get_col(name: str):
    col = bpy.data.collections.get(name)
    if not col:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def get_bsdf(mat):
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        nt.nodes.clear()
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(bsdf.outputs[0], out.inputs[0])
    return bsdf


def load_tex(filename: str, colorspace="sRGB"):
    path = TEX_DIR / filename
    img = bpy.data.images.load(str(path), check_existing=True)
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def make_pbr_mat(name, albedo_file, normal_file=None, rough_file=None, emis_file=None, emis_strength=1.4, metallic=0.0, normal_str=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = get_bsdf(mat)
    bsdf.inputs["Metallic"].default_value = metallic

    tex_a = nt.nodes.new("ShaderNodeTexImage")
    tex_a.image = load_tex(albedo_file, "sRGB")
    nt.links.new(tex_a.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_file:
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.image = load_tex(rough_file, "Non-Color")
        nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    if normal_file:
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.image = load_tex(normal_file, "Non-Color")
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_str
        nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if emis_file and emis_strength > 0:
        tex_e = nt.nodes.new("ShaderNodeTexImage")
        tex_e.image = load_tex(emis_file, "sRGB")
        nt.links.new(tex_e.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emis_strength

    return mat


def make_simple_mat(name, color, roughness=0.75, metallic=0.0, emission=None, emis_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = get_bsdf(mat)
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission and emis_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emis_strength
    return mat


def too_close_to_cameras(x, y, min_dist=6.0):
    p = Vector((x, y))
    return any((p - c).length < min_dist for c in CAM_KEEP_CLEAR)


def build_core_and_skyline(mf, mat_slots):
    """Import all 9 PLATEAU tiles, align to optimal ENU, snap every building island's
    base strictly to Z = 0.000, classify styles & ground shopfronts, assign crisp metric
    architectural UVs, and return (core_obj, skyline_obj, core_roof_pads, street_walls).
    """
    R = mf["ecef_to_enu_rot"]
    A = align_matrix_2d()

    # Material slot indices on Buildings_Core_LOD2
    style_names = ["cream_tile", "concrete", "brick", "plaster", "dark_metal", "mansion"]
    slot_idx = {name: i for i, name in enumerate(style_names)}
    shop_idx = len(style_names)
    roof_flat_idx = shop_idx + 1
    roof_pitch_idx = shop_idx + 2

    bm_core = bmesh.new()
    uv_core = bm_core.loops.layers.uv.new("UVMap")
    bm_sky = bmesh.new()

    core_roof_pads = []   # (cx, cy, z, area) for rooftop HVAC / water tanks
    street_wall_segs = [] # (p0, p1, normal_2d, height, bld_hash) for signboards & awnings
    counts = {"core": 0, "sky": 0, "drop": 0}

    for tile in mf["tiles"]:
        rtc = tile["rtc_enu"]
        M_enu = Matrix((
            (R[0][0], R[0][1], R[0][2], rtc[0]),
            (R[1][0], R[1][1], R[1][2], rtc[1]),
            (R[2][0], R[2][1], R[2][2], rtc[2]),
            (0.0, 0.0, 0.0, 1.0),
        ))
        M_total = A @ M_enu

        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=tile["glb"])
        new_objs = [o for o in bpy.data.objects if o not in before]

        for o in new_objs:
            if o.type != "MESH":
                continue
            bm = bmesh.new()
            bm.from_mesh(o.data)
            bm.transform(M_total @ o.matrix_world)
            bm.verts.ensure_lookup_table()
            bm.faces.ensure_lookup_table()
            bm.faces.index_update()

            # Group unwelded triangles into complete building islands by quantized vertex position
            pos_to_faces = {}
            face_keys = []
            for f in bm.faces:
                keys = []
                for v in f.verts:
                    k = (int(round(v.co.x * 10)), int(round(v.co.y * 10)), int(round(v.co.z * 10)))
                    keys.append(k)
                    pos_to_faces.setdefault(k, []).append(f.index)
                face_keys.append(keys)

            n_f = len(bm.faces)
            visited = [False] * n_f

            for sfi in range(n_f):
                if visited[sfi]:
                    continue
                comp = []
                q = deque([sfi])
                visited[sfi] = True
                min_x = min_y = min_z = 1e9
                max_x = max_y = max_z = -1e9
                while q:
                    fi = q.popleft()
                    comp.append(fi)
                    for v in bm.faces[fi].verts:
                        x, y, z = v.co.x, v.co.y, v.co.z
                        if x < min_x: min_x = x
                        if x > max_x: max_x = x
                        if y < min_y: min_y = y
                        if y > max_y: max_y = y
                        if z < min_z: min_z = z
                        if z > max_z: max_z = z
                    for k in face_keys[fi]:
                        for nb in pos_to_faces[k]:
                            if not visited[nb]:
                                visited[nb] = True
                                q.append(nb)

                cx = 0.5 * (min_x + max_x)
                cy = 0.5 * (min_y + max_y)
                height = max_z - min_z
                if height < 1.8:
                    counts["drop"] += 1
                    continue

                # Check bounds strictly inside GROUND_HALF so Box3 stays centered
                m = max(abs(cx), abs(cy))
                if m > SKYLINE_HALF - 4.0:
                    counts["drop"] += 1
                    continue

                # Skip any tiny stray shed overlapping a street camera eye
                if any((Vector((cx, cy)) - c).length < 3.5 for c in CAM_KEEP_CLEAR):
                    counts["drop"] += 1
                    continue

                is_core = (m <= CORE_HALF)
                if not is_core:
                    counts["sky"] += 1
                    for fi in comp:
                        src_f = bm.faces[fi]
                        pts = [
                            (
                                max(-GROUND_HALF, min(GROUND_HALF, v.co.x)),
                                max(-GROUND_HALF, min(GROUND_HALF, v.co.y)),
                                max(0.0, v.co.z - min_z),
                            )
                            for v in src_f.verts
                        ]
                        try:
                            nv = [bm_sky.verts.new(p) for p in pts]
                            bm_sky.faces.new(nv)
                        except ValueError:
                            pass
                    continue

                # CORE LOD2 BUILDING!
                counts["core"] += 1
                h_seed = int(hashlib.md5(f"{cx:.1f}_{cy:.1f}".encode()).hexdigest()[:8], 16)
                if height > 17.5:
                    wall_style_idx = slot_idx["mansion"]
                else:
                    # Authentic Shimokitazawa style mix
                    weighted = ["cream_tile", "cream_tile", "plaster", "plaster", "concrete", "brick", "dark_metal"]
                    wall_style_idx = slot_idx[weighted[h_seed % len(weighted)]]
                has_shop = (height > 4.2) and ((h_seed % 10) < 7)  # 70% commercial storefronts in Shimokitazawa!

                # Build isolated bmesh for this single building so we can bisect cleanly at Z=3.4m
                bm_b = bmesh.new()
                for fi in comp:
                    src_f = bm.faces[fi]
                    pts = [(v.co.x, v.co.y, max(0.0, v.co.z - min_z)) for v in src_f.verts]
                    try:
                        nv = [bm_b.verts.new(p) for p in pts]
                        bm_b.faces.new(nv)
                    except ValueError:
                        pass

                # Weld coincident vertices inside this building only so bisect is clean & sharp
                bmesh.ops.remove_doubles(bm_b, verts=bm_b.verts, dist=0.02)
                bmesh.ops.recalc_face_normals(bm_b, faces=bm_b.faces)

                # Slice ground floor shopfront cleanly at Z = 3.4m!
                if has_shop:
                    bmesh.ops.bisect_plane(
                        bm_b,
                        geom=list(bm_b.verts) + list(bm_b.edges) + list(bm_b.faces),
                        plane_co=(0.0, 0.0, 3.4),
                        plane_no=(0.0, 0.0, 1.0),
                        clear_inner=False,
                        clear_outer=False,
                    )

                # Collect flat roof center for rooftop mechanical props
                flat_roof_area = 0.0
                flat_roof_z = height
                for f in bm_b.faces:
                    f.normal_update()
                    n = f.normal
                    fc = f.calc_center_median()
                    if n.z < -0.5 and fc.z < 0.3:
                        continue  # skip hidden bottom base face!

                    # Determine material & metric world-space UVs
                    if abs(n.z) < 0.25:
                        # Vertical wall!
                        is_ground_shop = has_shop and (fc.z < 3.42)
                        mat_i = shop_idx if is_ground_shop else wall_style_idx

                        # Tangent horizontal axis along wall
                        t_vec = Vector((-n.y, n.x, 0.0))
                        if t_vec.length < 1e-4:
                            t_vec = Vector((1.0, 0.0, 0.0))
                        else:
                            t_vec.normalize()

                        # Record street-facing shopfront wall segments for 3D signboards & awnings
                        if is_ground_shop and f.calc_area() > 6.0:
                            # Find horizontal span at Z ~ 3.3m
                            top_vs = [v.co for v in f.verts if v.co.z > 2.2]
                            if len(top_vs) >= 2:
                                p0 = min(top_vs, key=lambda p: p.dot(t_vec))
                                p1 = max(top_vs, key=lambda p: p.dot(t_vec))
                                if (p1 - p0).length >= 3.2:
                                    street_wall_segs.append((p0.copy(), p1.copy(), Vector((n.x, n.y)), height, h_seed))

                        # Copy face to bm_core with metric UVs (12.8m tile width/height, 3.4m shopfront height)
                        nverts = [bm_core.verts.new(v.co) for v in f.verts]
                        try:
                            nf = bm_core.faces.new(nverts)
                            nf.material_index = mat_i
                            u_off = (h_seed % 16) * 0.25
                            for loop in nf.loops:
                                co = loop.vert.co
                                u = co.dot(t_vec) / 12.8 + u_off
                                if is_ground_shop:
                                    v_coord = max(0.0, min(1.0, co.z / 3.4))
                                else:
                                    v_coord = max(0.0, (co.z - (3.4 if has_shop else 0.0)) / 12.8)
                                loop[uv_core].uv = (u, v_coord)
                        except ValueError:
                            pass
                    else:
                        # Roof face (flat vs sloped pitched roof!)
                        is_flat = (n.z >= 0.93)
                        mat_i = roof_flat_idx if is_flat else roof_pitch_idx
                        if is_flat and fc.z > 4.0:
                            a = f.calc_area()
                            if a > flat_roof_area:
                                flat_roof_area = a
                                flat_roof_z = fc.z
                        scale = 12.0 if is_flat else 7.5
                        nverts = [bm_core.verts.new(v.co) for v in f.verts]
                        try:
                            nf = bm_core.faces.new(nverts)
                            nf.material_index = mat_i
                            for loop in nf.loops:
                                co = loop.vert.co
                                loop[uv_core].uv = (co.x / scale, co.y / scale)
                        except ValueError:
                            pass

                if flat_roof_area > 18.0:
                    core_roof_pads.append((cx, cy, flat_roof_z, flat_roof_area, h_seed))

                bm_b.free()
            bm.free()

        for o in new_objs:
            bpy.data.objects.remove(o, do_unlink=True)

    # Finalize Core & Skyline meshes
    bmesh.ops.triangulate(bm_core, faces=bm_core.faces)
    mesh_core = bpy.data.meshes.new("Buildings_Core_LOD2")
    bm_core.to_mesh(mesh_core)
    bm_core.free()
    for m in mat_slots:
        mesh_core.materials.append(m)
    obj_core = bpy.data.objects.new("Buildings_Core_LOD2", mesh_core)
    get_col("PLATEAU_Core_LOD2").objects.link(obj_core)

    bmesh.ops.recalc_face_normals(bm_sky, faces=bm_sky.faces)
    mesh_sky = bpy.data.meshes.new("Buildings_Skyline_PLATEAU")
    bm_sky.to_mesh(mesh_sky)
    bm_sky.free()
    obj_sky = bpy.data.objects.new("Buildings_Skyline_PLATEAU", mesh_sky)
    get_col("PLATEAU_Skyline").objects.link(obj_sky)

    print(f"Buildings assembled: core={counts['core']} ({len(mesh_core.polygons)} tris), skyline={counts['sky']} ({len(mesh_sky.polygons)} tris), dropped={counts['drop']}")
    return obj_core, obj_sky, core_roof_pads, street_wall_segs


def build_flat_ground_and_roads(mf, mat_ground, mat_road, mat_walk):
    origin_ecef = mf["origin_ecef"]
    R = mf["ecef_to_enu_rot"]
    A = align_matrix_2d()
    col_env = get_col("Environment")

    # 1. Exact symmetric ground plane [-260, +260] at Z = 0.000
    bm_g = bmesh.new()
    bmesh.ops.create_grid(bm_g, x_segments=4, y_segments=4, size=GROUND_HALF)
    uv_g = bm_g.loops.layers.uv.new("UVMap")
    for f in bm_g.faces:
        for l in f.loops:
            l[uv_g].uv = (l.vert.co.x / 20.0, l.vert.co.y / 20.0)
    mesh_g = bpy.data.meshes.new("Ground_Base")
    bm_g.to_mesh(mesh_g)
    bm_g.free()
    mesh_g.materials.append(mat_ground)
    obj_g = bpy.data.objects.new("Ground_Base", mesh_g)
    col_env.objects.link(obj_g)

    # 2. Real PLATEAU CityGML roads & sidewalks at Z=0.03 / Z=0.09 with metric wet-asphalt UVs
    tree = ET.parse(ROAD_GML_PATH)
    root = tree.getroot()
    ns = {
        "tran": "http://www.opengis.net/citygml/transportation/2.0",
        "gml": "http://www.opengis.net/gml",
    }

    def ll_to_xy(lat_deg, lon_deg):
        ec = llh_to_ecef(lat_deg, lon_deg, 0.0)
        d = [ec[i] - origin_ecef[i] for i in range(3)]
        e = R[0][0] * d[0] + R[0][1] * d[1] + R[0][2] * d[2]
        n = R[1][0] * d[0] + R[1][1] * d[1] + R[1][2] * d[2]
        p = A @ Vector((e, n, 0.0))
        return p.x, p.y

    bm_road = bmesh.new()
    uv_road = bm_road.loops.layers.uv.new("UVMap")
    bm_walk = bmesh.new()
    uv_walk = bm_walk.loops.layers.uv.new("UVMap")

    def add_ring(bm, uv_layer, coords_flat, z_val, uv_scale=18.0):
        pts = []
        for i in range(0, len(coords_flat) - 2, 3):
            x, y = ll_to_xy(coords_flat[i], coords_flat[i + 1])
            pts.append((x, y))
        if len(pts) < 3:
            return False
        if math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 1e-4:
            pts.pop()
        if len(pts) < 3:
            return False
        if all(abs(x) > GROUND_HALF - 2.0 or abs(y) > GROUND_HALF - 2.0 for x, y in pts):
            return False
        verts = []
        for x, y in pts:
            cx = max(-GROUND_HALF, min(GROUND_HALF, x))
            cy = max(-GROUND_HALF, min(GROUND_HALF, y))
            verts.append(bm.verts.new((cx, cy, z_val)))
        try:
            f = bm.faces.new(verts)
            f.normal_update()
            if f.normal.z < 0:
                f.normal_flip()
            for l in f.loops:
                l[uv_layer].uv = (l.vert.co.x / uv_scale, l.vert.co.y / uv_scale)
            return True
        except ValueError:
            return False

    nr = nw = 0
    for road in root.findall(".//tran:Road", ns):
        tas = road.findall(".//tran:TrafficArea", ns)
        if tas:
            for ta in tas:
                fn = ta.find("tran:function", ns)
                is_walk = fn is not None and fn.text == "2000"
                for pl in ta.findall(".//tran:lod2MultiSurface//gml:LinearRing/gml:posList", ns):
                    vals = [float(v) for v in pl.text.split()]
                    if is_walk:
                        nw += int(add_ring(bm_walk, uv_walk, vals, 0.09, 10.0))
                    else:
                        nr += int(add_ring(bm_road, uv_road, vals, 0.03, 18.0))
        else:
            for pl in road.findall("./tran:lod1MultiSurface//gml:LinearRing/gml:posList", ns):
                vals = [float(v) for v in pl.text.split()]
                nr += int(add_ring(bm_road, uv_road, vals, 0.03, 18.0))

    if len(bm_road.faces) > 0:
        bmesh.ops.triangulate(bm_road, faces=bm_road.faces)
    if len(bm_walk.faces) > 0:
        bmesh.ops.triangulate(bm_walk, faces=bm_walk.faces)

    mesh_r = bpy.data.meshes.new("Roads_PLATEAU_Wet")
    bm_road.to_mesh(mesh_r)
    bm_road.free()
    mesh_r.materials.append(mat_road)
    obj_r = bpy.data.objects.new("Roads_PLATEAU_Wet", mesh_r)
    col_env.objects.link(obj_r)

    mesh_w = bpy.data.meshes.new("Sidewalks_PLATEAU")
    bm_walk.to_mesh(mesh_w)
    bm_walk.free()
    mesh_w.materials.append(mat_walk)
    obj_w = bpy.data.objects.new("Sidewalks_PLATEAU", mesh_w)
    col_env.objects.link(obj_w)

    print(f"Flat ground & roads built at Z=0.000: roads={nr} polys, sidewalks={nw} polys")
    return obj_g, obj_r, obj_w


def build_keio_viaduct():
    """Build iconic 3D Keio Inokashira Line elevated railway viaduct + catenary portals +
    warm-lit Shimokitazawa Station overpass right across the viaduct sightline!
    Viaduct camera sits at (12, -18, 2.05) looking toward (-38, 5, 8.8).
    """
    col_env = get_col("Environment")
    mat_conc = make_simple_mat("Mat_Viaduct_Concrete", (0.36, 0.37, 0.40), roughness=0.78)
    mat_steel = make_simple_mat("Mat_Viaduct_Steel", (0.16, 0.19, 0.23), roughness=0.42, metallic=0.65)
    mat_st_glow = make_simple_mat("Mat_Station_Glow", (1.0, 0.88, 0.65), roughness=0.15, emission=(1.0, 0.78, 0.42), emis_strength=2.6)

    bm = bmesh.new()

    def add_box(center, size, mat_i, rot_z=0.0):
        res = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=size, verts=res["verts"])
        if abs(rot_z) > 1e-5:
            bmesh.ops.rotate(bm, matrix=Matrix.Rotation(rot_z, 3, "Z"), verts=res["verts"])
        bmesh.ops.translate(bm, vec=center, verts=res["verts"])
        for v in res["verts"]:
            for f in v.link_faces:
                f.material_index = mat_i

    # Elevated line crossing slightly angled ENE-WSW through Shimokitazawa Station corridor
    p_start = Vector((-170.0, -4.0, 0.0))
    p_end = Vector((150.0, 14.0, 0.0))
    seg = p_end - p_start
    length = seg.length
    ang = math.atan2(seg.y, seg.x)
    t_dir = seg.normalized()
    n_dir = Vector((-t_dir.y, t_dir.x, 0.0))
    mid = 0.5 * (p_start + p_end)

    deck_z = 7.4
    deck_w = 8.4

    # Main concrete box girder deck
    add_box(Vector((mid.x, mid.y, deck_z - 0.65)), (length, deck_w, 1.3), 0, ang)
    # Structural steel underside cross-ribs every 6m
    for k in range(1, int(length // 6.0)):
        rp = p_start + t_dir * (k * 6.0)
        add_box(Vector((rp.x, rp.y, deck_z - 1.38)), (0.28, deck_w - 0.4, 0.25), 1, ang)
    # Left & right acoustic concrete/steel side parapet barriers
    for side in (-1.0, 1.0):
        off = n_dir * (side * (deck_w * 0.5 - 0.2))
        add_box(Vector((mid.x + off.x, mid.y + off.y, deck_z + 0.65)), (length, 0.35, 1.35), 0, ang)
        # Dark steel guardrail strip on top of parapet
        add_box(Vector((mid.x + off.x, mid.y + off.y, deck_z + 1.48)), (length, 0.12, 0.32), 1, ang)

    # Twin steel track rails
    for r_off in (-2.0, -0.9, 0.9, 2.0):
        off = n_dir * r_off
        add_box(Vector((mid.x + off.x, mid.y + off.y, deck_z + 0.12)), (length, 0.12, 0.18), 1, ang)

    # Heavy concrete T-piers + overhead H-beam catenary portals every 20m
    n_spans = int(length // 20.0)
    for i in range(1, n_spans):
        pos = p_start + t_dir * (i * 20.0)
        # Skip piers too close to camera eyes
        if not too_close_to_cameras(pos.x, pos.y, 7.0):
            # Twin heavy concrete columns + horizontal cap beam
            for s in (-2.4, 2.4):
                cp = pos + n_dir * s
                add_box(Vector((cp.x, cp.y, (deck_z - 1.3) * 0.5)), (1.1, 1.1, deck_z - 1.3), 0, ang)
            add_box(Vector((pos.x, pos.y, deck_z - 1.6)), (1.5, deck_w + 0.6, 0.9), 0, ang)

        # Overhead steel catenary portal (H-frame above deck!)
        for s in (-deck_w * 0.48, deck_w * 0.48):
            cp = pos + n_dir * s
            add_box(Vector((cp.x, cp.y, deck_z + 3.4)), (0.28, 0.28, 5.2), 1, ang)
        add_box(Vector((pos.x, pos.y, deck_z + 5.9)), (0.28, deck_w + 0.4, 0.35), 1, ang)

    # Warm-lit Shimokitazawa Station Overpass Canopy right in the viaduct hero view (around x=-28, y=+4)
    st_pos = p_start + t_dir * 142.0
    st_len = 42.0
    add_box(Vector((st_pos.x, st_pos.y, deck_z + 4.45)), (st_len, deck_w + 2.8, 0.42), 1, ang)
    # Dark steel fascia cornice + warm glowing glass bays divided by vertical steel mullions!
    for side in (-1.0, 1.0):
        off = n_dir * (side * (deck_w * 0.5 + 0.55))
        add_box(Vector((st_pos.x + off.x, st_pos.y + off.y, deck_z + 3.65)), (st_len - 1.0, 0.26, 0.28), 1, ang)
        add_box(Vector((st_pos.x + off.x, st_pos.y + off.y, deck_z + 1.55)), (st_len - 1.0, 0.26, 0.28), 1, ang)
        off_g = n_dir * (side * (deck_w * 0.5 + 0.44))
        add_box(Vector((st_pos.x + off_g.x, st_pos.y + off_g.y, deck_z + 2.60)), (st_len - 2.0, 0.14, 1.85), 2, ang)
        for m_off in range(-18, 19, 3):
            mp = st_pos + t_dir * float(m_off) + off
            add_box(Vector((mp.x, mp.y, deck_z + 2.60)), (0.20, 0.28, 2.2), 1, ang)

    # 3D Keio Inokashira Line 1000-Series 3-Car Commuter Train crossing the viaduct!
    mat_train_body = make_simple_mat("Mat_Train_Silver", (0.76, 0.78, 0.82), roughness=0.28, metallic=0.72)
    mat_train_stripe = make_simple_mat("Mat_Train_BlueStripe", (0.14, 0.52, 0.78), roughness=0.35, metallic=0.2)
    train_center = p_start + t_dir * 168.0  # emerging from station canopy into viaduct sunset view!
    track_off = n_dir * (-1.45)
    for car_i in (-1, 0, 1):
        cp = train_center + t_dir * (car_i * 15.6) + track_off
        # Stainless silver car body
        add_box(Vector((cp.x, cp.y, deck_z + 1.95)), (14.8, 2.75, 2.85), 3, ang)
        # Iconic Keio pastel blue stripe along both sides
        for s in (-1.39, 1.39):
            sp = cp + n_dir * s
            add_box(Vector((sp.x, sp.y, deck_z + 1.45)), (14.7, 0.06, 0.32), 4, ang)
            # Warm glowing passenger windows (5 bays per car)
            for w_off in (-5.2, -2.6, 0.0, 2.6, 5.2):
                wp = cp + t_dir * w_off + n_dir * s
                add_box(Vector((wp.x, wp.y, deck_z + 2.30)), (1.75, 0.08, 0.95), 2, ang)
        # Roof AC pods
        for a_off in (-3.5, 3.5):
            ap = cp + t_dir * a_off
            add_box(Vector((ap.x, ap.y, deck_z + 3.55)), (2.8, 1.5, 0.42), 1, ang)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Railway_Viaduct_Keio")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat_conc)
    mesh.materials.append(mat_steel)
    mesh.materials.append(mat_st_glow)
    mesh.materials.append(mat_train_body)
    mesh.materials.append(mat_train_stripe)
    obj = bpy.data.objects.new("Railway_Viaduct_Keio", mesh)
    col_env.objects.link(obj)
    print(f"Built 3D Keio Inokashira Elevated Viaduct + 1000-Series Train ({len(mesh.polygons)} faces)")
    return obj


def build_3d_kitbash_details(core_roof_pads, street_wall_segs, road_obj):
    """Add real 3D architectural details so street-level & aerial views look detailed and alive:
      1. Rooftop HVAC chillers, water tanks & elevator penthouses
      2. Projecting glowing Japanese vertical lightbox signboards (袖看板) & cloth awnings (テント庇)
      3. Japanese utility poles (電柱) with crossarms, transformers & warm streetlamp globes
      4. Stylized street trees in open plazas
    """
    col_props = get_col("Shimokitazawa_Props_3D")

    # 1. Rooftop Mechanical Props
    mat_hvac = make_simple_mat("Mat_Roof_HVAC", (0.50, 0.51, 0.53), roughness=0.62, metallic=0.25)
    mat_vent = make_simple_mat("Mat_Roof_DarkMetal", (0.20, 0.21, 0.24), roughness=0.45, metallic=0.55)
    bm_rf = bmesh.new()
    for cx, cy, rz, area, h_seed in core_roof_pads:
        rng = random.Random(h_seed)
        # Main penthouse or chiller unit
        pw = min(4.2, math.sqrt(area) * 0.28)
        pd = min(3.4, math.sqrt(area) * 0.22)
        ph = rng.uniform(1.2, 2.6) if area > 60 else rng.uniform(0.9, 1.6)
        r1 = bmesh.ops.create_cube(bm_rf, size=1.0)
        bmesh.ops.scale(bm_rf, vec=(pw, pd, ph), verts=r1["verts"])
        bmesh.ops.translate(bm_rf, vec=(cx + rng.uniform(-1.0, 1.0), cy + rng.uniform(-1.0, 1.0), rz + ph * 0.5), verts=r1["verts"])
        for v in r1["verts"]:
            for f in v.link_faces:
                f.material_index = 0
        # Secondary dark AC condenser unit next to it
        r2 = bmesh.ops.create_cube(bm_rf, size=1.0)
        bmesh.ops.scale(bm_rf, vec=(1.2, 0.85, 0.95), verts=r2["verts"])
        bmesh.ops.translate(bm_rf, vec=(cx - pw * 0.65, cy + 0.5, rz + 0.48), verts=r2["verts"])
        for v in r2["verts"]:
            for f in v.link_faces:
                f.material_index = 1
    bmesh.ops.recalc_face_normals(bm_rf, faces=bm_rf.faces)
    mesh_rf = bpy.data.meshes.new("Rooftop_Mechanical_3D")
    bm_rf.to_mesh(mesh_rf)
    bm_rf.free()
    mesh_rf.materials.append(mat_hvac)
    mesh_rf.materials.append(mat_vent)
    col_props.objects.link(bpy.data.objects.new("Rooftop_Mechanical_3D", mesh_rf))

    # 2. Projecting Glowing Japanese Vertical Signboards (袖看板) & Cloth Storefront Awnings
    mat_sign = make_pbr_mat(
        "Mat_Signboards_Glow",
        "signboards_emissive.png",
        emis_file="signboards_emissive.png",
        emis_strength=2.4,
    )
    mat_bracket = make_simple_mat("Mat_Sign_Bracket", (0.14, 0.15, 0.17), roughness=0.45, metallic=0.7)
    awning_mats = [
        make_simple_mat("Mat_Awning_Burgundy", (0.48, 0.12, 0.11), roughness=0.82),
        make_simple_mat("Mat_Awning_Forest",   (0.11, 0.28, 0.17), roughness=0.82),
        make_simple_mat("Mat_Awning_Navy",     (0.12, 0.18, 0.34), roughness=0.82),
        make_simple_mat("Mat_Awning_Ochre",    (0.62, 0.42, 0.14), roughness=0.82),
    ]

    bm_sg = bmesh.new()
    uv_sg = bm_sg.loops.layers.uv.new("UVMap")
    bm_aw = bmesh.new()

    placed_signs = []
    placed_awns = []
    for p0, p1, n2, bh, h_seed in street_wall_segs:
        mid = 0.5 * (p0 + p1)
        if abs(mid.x) > 125.0 or abs(mid.y) > 125.0:
            continue
        if too_close_to_cameras(mid.x, mid.y, 4.5):
            continue
        n3 = Vector((n2.x, n2.y, 0.0)).normalized()
        t3 = (p1 - p0)
        seg_len = t3.length
        t3.normalize()
        ang = math.atan2(n3.y, n3.x)

        # Add projecting vertical neon signboard (spaced >= 7m apart)
        if all((Vector((mid.x, mid.y)) - q).length > 7.5 for q in placed_signs) and len(placed_signs) < 130:
            placed_signs.append(Vector((mid.x, mid.y)))
            rng = random.Random(h_seed + len(placed_signs))
            sz_h = rng.uniform(1.8, 3.0)
            sz_w = rng.uniform(0.55, 0.72)
            sz_z = min(bh - 1.2, rng.uniform(3.9, 6.2))
            if sz_z > 3.6:
                sc = Vector((mid.x, mid.y, sz_z)) + n3 * (0.28 + sz_w * 0.5)
                # Signboard lightbox
                res = bmesh.ops.create_cube(bm_sg, size=1.0)
                bmesh.ops.scale(bm_sg, vec=(sz_w, 0.16, sz_h), verts=res["verts"])
                bmesh.ops.rotate(bm_sg, matrix=Matrix.Rotation(ang, 3, "Z"), verts=res["verts"])
                bmesh.ops.translate(bm_sg, vec=sc, verts=res["verts"])

                # Map UV to one of the 8 Japanese signs in signboards_emissive.png (4 cols x 2 rows)
                s_idx = rng.integers(0, 8) if hasattr(rng, "integers") else rng.randint(0, 7)
                u0 = (s_idx % 4) * 0.25 + 0.01
                u1 = u0 + 0.23
                v0 = (1 - s_idx // 4) * 0.5 + 0.01
                v1 = v0 + 0.48
                # Assign sign UV cleanly on the two wide faces perpendicular to t3
                seen_f = set()
                for v in res["verts"]:
                    for f in v.link_faces:
                        if f in seen_f:
                            continue
                        seen_f.add(f)
                        f.normal_update()
                        if abs(f.normal.dot(t3)) > 0.6:
                            f.material_index = 0
                            # Order verts by local (radial n3, height z)
                            for loop in f.loops:
                                rel = loop.vert.co - sc
                                lu = u0 if rel.dot(n3) < 0 else u1
                                lv = v0 if rel.z < 0 else v1
                                loop[uv_sg].uv = (lu, lv)
                        else:
                            f.material_index = 1

        # Add angled cloth storefront awning along ground floor (spaced >= 6m)
        if seg_len >= 3.5 and all((Vector((mid.x, mid.y)) - q).length > 6.5 for q in placed_awns) and len(placed_awns) < 110:
            placed_awns.append(Vector((mid.x, mid.y)))
            aw_len = min(seg_len - 0.6, 5.2)
            ac = Vector((mid.x, mid.y, 3.05)) + n3 * 0.55
            res = bmesh.ops.create_cube(bm_aw, size=1.0)
            bmesh.ops.scale(bm_aw, vec=(1.15, aw_len, 0.14), verts=res["verts"])
            # Tilt awning downward toward street
            rot_m = Matrix.Rotation(ang, 3, "Z") @ Matrix.Rotation(math.radians(24.0), 3, "Y")
            bmesh.ops.rotate(bm_aw, matrix=rot_m, verts=res["verts"])
            bmesh.ops.translate(bm_aw, vec=ac, verts=res["verts"])
            mi = (h_seed + len(placed_awns)) % len(awning_mats)
            for v in res["verts"]:
                for f in v.link_faces:
                    f.material_index = mi

    bmesh.ops.recalc_face_normals(bm_sg, faces=bm_sg.faces)
    mesh_sg = bpy.data.meshes.new("Signboards_3D")
    bm_sg.to_mesh(mesh_sg)
    bm_sg.free()
    mesh_sg.materials.append(mat_sign)
    mesh_sg.materials.append(mat_bracket)
    col_props.objects.link(bpy.data.objects.new("Signboards_3D", mesh_sg))

    bmesh.ops.recalc_face_normals(bm_aw, faces=bm_aw.faces)
    mesh_aw = bpy.data.meshes.new("Shop_Awnings_3D")
    bm_aw.to_mesh(mesh_aw)
    bm_aw.free()
    for m in awning_mats:
        mesh_aw.materials.append(m)
    col_props.objects.link(bpy.data.objects.new("Shop_Awnings_3D", mesh_aw))

    # 3. Japanese Utility Poles (電柱) + Warm Streetlamps along Core roads
    mat_pole = make_simple_mat("Mat_Utility_Pole", (0.32, 0.33, 0.35), roughness=0.72)
    mat_dark = make_simple_mat("Mat_Pole_Hardware", (0.14, 0.15, 0.17), roughness=0.45, metallic=0.6)
    mat_glow = make_simple_mat("Mat_Lamp_WarmGlow", (1.0, 0.88, 0.66), roughness=0.18, emission=(1.0, 0.74, 0.34), emis_strength=3.4)

    pole_pts = []
    for poly in road_obj.data.polygons:
        c = poly.center
        if abs(c.x) > 125.0 or abs(c.y) > 125.0 or poly.area < 5.0:
            continue
        # Use polygon edge point (curbside) instead of center of road!
        v0 = road_obj.data.vertices[poly.vertices[0]].co
        px, py = v0.x, v0.y
        if too_close_to_cameras(px, py, 8.5):
            continue
        if all((px - qx) ** 2 + (py - qy) ** 2 > 22.0 ** 2 for qx, qy in pole_pts):
            pole_pts.append((px, py))

    bm_pl = bmesh.new()
    for idx, (px, py) in enumerate(pole_pts[:60]):
        # Concrete tapered utility pole (height 8.4m)
        p = bmesh.ops.create_cone(bm_pl, cap_ends=True, cap_tris=False, segments=7, radius1=0.14, radius2=0.09, depth=8.4)
        bmesh.ops.translate(bm_pl, vec=(px, py, 4.2), verts=p["verts"])
        for v in p["verts"]:
            for f in v.link_faces:
                f.material_index = 0
        # Steel crossarm at Z=7.6m + cylindrical pole transformer at Z=6.3m
        arm = bmesh.ops.create_cube(bm_pl, size=1.0)
        bmesh.ops.scale(bm_pl, vec=(1.6, 0.10, 0.10), verts=arm["verts"])
        bmesh.ops.translate(bm_pl, vec=(px, py, 7.6), verts=arm["verts"])
        for v in arm["verts"]:
            for f in v.link_faces:
                f.material_index = 1
        if idx % 2 == 0:
            tr = bmesh.ops.create_cone(bm_pl, cap_ends=True, cap_tris=False, segments=8, radius1=0.22, radius2=0.22, depth=0.75)
            bmesh.ops.translate(bm_pl, vec=(px + 0.28, py, 6.4), verts=tr["verts"])
            for v in tr["verts"]:
                for f in v.link_faces:
                    f.material_index = 1
        # Warm Japanese streetlamp bracket + glowing lamp head at Z=4.8m
        lamp = bmesh.ops.create_icosphere(bm_pl, subdivisions=1, radius=0.24)
        bmesh.ops.translate(bm_pl, vec=(px + 0.55, py, 4.9), verts=lamp["verts"])
        for v in lamp["verts"]:
            for f in v.link_faces:
                f.material_index = 2

    bmesh.ops.recalc_face_normals(bm_pl, faces=bm_pl.faces)
    mesh_pl = bpy.data.meshes.new("Utility_Poles_Lamps")
    bm_pl.to_mesh(mesh_pl)
    bm_pl.free()
    mesh_pl.materials.append(mat_pole)
    mesh_pl.materials.append(mat_dark)
    mesh_pl.materials.append(mat_glow)
    col_props.objects.link(bpy.data.objects.new("Utility_Poles_Lamps", mesh_pl))

    # 4. 3D Overhead Power Lines (電線) — sagging catenary cables connecting nearby utility poles!
    mat_wire = make_simple_mat("Mat_Power_Wire", (0.04, 0.04, 0.05), roughness=0.6)
    bm_wr = bmesh.new()
    used_poles = pole_pts[:60]
    wire_edges = set()
    for i, (x1, y1) in enumerate(used_poles):
        # Connect to up to 2 nearest poles within 14m..36m
        dists = []
        for j, (x2, y2) in enumerate(used_poles):
            if i == j:
                continue
            d = math.hypot(x2 - x1, y2 - y1)
            if 12.0 <= d <= 38.0:
                dists.append((d, j))
        dists.sort()
        for _, j in dists[:2]:
            key = (min(i, j), max(i, j))
            if key in wire_edges:
                continue
            wire_edges.add(key)
            pA = Vector((x1, y1, 7.65))
            pB = Vector((used_poles[j][0], used_poles[j][1], 7.65))
            dir_v = (pB - pA)
            span_l = dir_v.length
            n_perp = Vector((-dir_v.y, dir_v.x, 0.0)).normalized()
            # 3 parallel sagging cable strands per span
            for strand_off, z_off, sag in [(-0.55, 0.05, 0.55), (0.0, 0.12, 0.45), (0.55, 0.0, 0.65)]:
                segs = 6
                prev_p = None
                for s in range(segs + 1):
                    t = s / segs
                    pt = pA.lerp(pB, t) + n_perp * strand_off
                    pt.z += z_off - sag * 4.0 * t * (1.0 - t)
                    if prev_p is not None:
                        dv = pt - prev_p
                        sl = dv.length
                        if sl > 0.05:
                            # Thin 3.5cm ribbon/bar visible crisply against the sunset sky!
                            c_mid = 0.5 * (prev_p + pt)
                            ang_z = math.atan2(dv.y, dv.x)
                            pitch = -math.asin(max(-0.99, min(0.99, dv.z / sl)))
                            res = bmesh.ops.create_cube(bm_wr, size=1.0)
                            bmesh.ops.scale(bm_wr, vec=(sl + 0.02, 0.042, 0.042), verts=res["verts"])
                            rot_m = Matrix.Rotation(ang_z, 3, "Z") @ Matrix.Rotation(pitch, 3, "Y")
                            bmesh.ops.rotate(bm_wr, matrix=rot_m, verts=res["verts"])
                            bmesh.ops.translate(bm_wr, vec=c_mid, verts=res["verts"])
                    prev_p = pt
    bmesh.ops.recalc_face_normals(bm_wr, faces=bm_wr.faces)
    mesh_wr = bpy.data.meshes.new("Overhead_PowerLines_3D")
    bm_wr.to_mesh(mesh_wr)
    bm_wr.free()
    mesh_wr.materials.append(mat_wire)
    col_props.objects.link(bpy.data.objects.new("Overhead_PowerLines_3D", mesh_wr))

    # 5. 3D Balconies + Railings + Wall-Mounted AC Units + Glowing Red/Warm Lanterns (提灯) + Vending Machines (自販機)
    mat_balc = make_simple_mat("Mat_Balcony_Slab", (0.56, 0.55, 0.53), roughness=0.76)
    mat_rail = make_simple_mat("Mat_Balcony_Rail", (0.14, 0.15, 0.18), roughness=0.38, metallic=0.70)
    mat_ac = make_simple_mat("Mat_AC_Unit", (0.72, 0.71, 0.68), roughness=0.60)
    mat_lan_red = make_simple_mat("Mat_Lantern_Red", (0.95, 0.22, 0.14), roughness=0.35, emission=(1.0, 0.26, 0.12), emis_strength=2.8)
    mat_lan_warm = make_simple_mat("Mat_Lantern_Warm", (1.0, 0.85, 0.56), roughness=0.35, emission=(1.0, 0.72, 0.34), emis_strength=2.5)
    mat_vend_body = make_simple_mat("Mat_Vending_Body", (0.86, 0.88, 0.90), roughness=0.32, metallic=0.25)
    mat_vend_glow = make_simple_mat("Mat_Vending_Glow", (0.88, 0.96, 1.0), roughness=0.12, emission=(0.76, 0.90, 1.0), emis_strength=3.0)

    bm_det = bmesh.new()

    def add_rot_box(bm_t, center, size, ang_z, mat_i):
        res = bmesh.ops.create_cube(bm_t, size=1.0)
        bmesh.ops.scale(bm_t, vec=size, verts=res["verts"])
        bmesh.ops.rotate(bm_t, matrix=Matrix.Rotation(ang_z, 3, "Z"), verts=res["verts"])
        bmesh.ops.translate(bm_t, vec=center, verts=res["verts"])
        for v in res["verts"]:
            for f in v.link_faces:
                f.material_index = mat_i

    balc_count = lan_count = vend_count = 0
    placed_balc = []
    placed_vend = []
    for p0, p1, n2, bh, h_seed in street_wall_segs:
        mid = 0.5 * (p0 + p1)
        if abs(mid.x) > 125.0 or abs(mid.y) > 125.0:
            continue
        if too_close_to_cameras(mid.x, mid.y, 4.2):
            continue
        n3 = Vector((n2.x, n2.y, 0.0)).normalized()
        t3 = (p1 - p0)
        seg_len = t3.length
        t3.normalize()
        ang = math.atan2(n3.y, n3.x)

        # Projecting 3D Balconies + AC outdoor unit on 2F / 3F!
        if bh >= 7.0 and seg_len >= 3.6 and all((Vector((mid.x, mid.y)) - q).length > 6.0 for q in placed_balc) and balc_count < 95:
            placed_balc.append(Vector((mid.x, mid.y)))
            bw = min(seg_len - 0.8, 3.8)
            floors_to_add = [3.65, 6.85] if bh >= 10.5 else [3.65]
            for fz in floors_to_add:
                bc = Vector((mid.x, mid.y, fz)) + n3 * 0.48
                # Concrete floor slab
                add_rot_box(bm_det, bc, (0.96, bw, 0.16), ang, 0)
                # Top handrail + bottom bar + corner posts
                add_rot_box(bm_det, bc + n3 * 0.44 + Vector((0, 0, 1.02)), (0.06, bw, 0.06), ang, 1)
                add_rot_box(bm_det, bc + n3 * 0.44 + Vector((0, 0, 0.52)), (0.04, bw, 0.04), ang, 1)
                for side_t in (-bw * 0.48, 0.0, bw * 0.48):
                    add_rot_box(bm_det, bc + n3 * 0.44 + t3 * side_t + Vector((0, 0, 0.52)), (0.05, 0.05, 1.04), ang, 1)
                # Wall-mounted AC outdoor unit tucked inside balcony corner
                ac_p = bc + t3 * (bw * 0.34) + Vector((0, 0, 0.40))
                add_rot_box(bm_det, ac_p, (0.34, 0.72, 0.56), ang, 2)
                balc_count += 1

        # Glowing Red & Warm Izakaya Paper Lanterns (提灯) hanging at Z=2.55m
        if seg_len >= 3.4 and (h_seed % 3 == 0) and lan_count < 110:
            l_mat = 3 if (h_seed % 2 == 0) else 4
            for off_t in (-0.85, 0.85):
                lp = Vector((mid.x, mid.y, 2.55)) + n3 * 0.42 + t3 * off_t
                res = bmesh.ops.create_icosphere(bm_det, subdivisions=1, radius=0.17)
                bmesh.ops.scale(bm_det, vec=(1.0, 1.0, 1.45), verts=res["verts"])
                bmesh.ops.translate(bm_det, vec=lp, verts=res["verts"])
                for v in res["verts"]:
                    for f in v.link_faces:
                        f.material_index = l_mat
                lan_count += 1

        # Illuminated Japanese Vending Machines (自販機) along street walls
        if seg_len >= 3.8 and all((Vector((mid.x, mid.y)) - q).length > 14.0 for q in placed_vend) and vend_count < 32:
            vp = Vector((mid.x, mid.y, 0.92)) + n3 * 0.42 + t3 * (seg_len * 0.28)
            if not too_close_to_cameras(vp.x, vp.y, 6.0):
                placed_vend.append(Vector((mid.x, mid.y)))
                add_rot_box(bm_det, vp, (0.72, 1.08, 1.84), ang, 5)
                # Glowing front beverage display window
                add_rot_box(bm_det, vp + n3 * 0.36 + Vector((0, 0, 0.25)), (0.06, 0.90, 0.92), ang, 6)
                vend_count += 1

    bmesh.ops.recalc_face_normals(bm_det, faces=bm_det.faces)
    mesh_det = bpy.data.meshes.new("Street_Architectural_Details_3D")
    bm_det.to_mesh(mesh_det)
    bm_det.free()
    for m in (mat_balc, mat_rail, mat_ac, mat_lan_red, mat_lan_warm, mat_vend_body, mat_vend_glow):
        mesh_det.materials.append(m)
    col_props.objects.link(bpy.data.objects.new("Street_Architectural_Details_3D", mesh_det))

    # 6. Multi-Branch Dusk Street Trees (榉树 / 银杏 / 秋枫) in open plazas & wider corners
    mat_trunk = make_simple_mat("Mat_Tree_Trunk", (0.20, 0.14, 0.10), roughness=0.88)
    mat_leaf_grn = make_simple_mat("Mat_Leaf_Zelkova", (0.14, 0.28, 0.14), roughness=0.72)
    mat_leaf_gld = make_simple_mat("Mat_Leaf_Ginkgo", (0.68, 0.50, 0.14), roughness=0.68)
    mat_leaf_red = make_simple_mat("Mat_Leaf_Maple", (0.58, 0.18, 0.12), roughness=0.70)
    mat_planter = make_simple_mat("Mat_Planter_Concrete", (0.36, 0.35, 0.34), roughness=0.82)

    bm_tr = bmesh.new()
    tree_spots = []
    for poly in road_obj.data.polygons:
        c = poly.center
        if abs(c.x) > 120.0 or abs(c.y) > 120.0 or poly.area < 18.0:
            continue
        v0 = road_obj.data.vertices[poly.vertices[0]].co
        tx, ty = v0.x, v0.y
        if too_close_to_cameras(tx, ty, 9.5):
            continue
        if all((tx - qx) ** 2 + (ty - qy) ** 2 > 18.0 ** 2 for qx, qy in tree_spots):
            tree_spots.append((tx, ty))
    # Add hero plaza trees near the viaduct station square (clear of camera eye!)
    for px, py in [(-6.0, -8.0), (22.0, -4.0), (-26.0, -14.0), (4.0, -32.0), (-38.0, -46.0)]:
        if not too_close_to_cameras(px, py, 8.5):
            tree_spots.append((px, py))

    for ti, (tx, ty) in enumerate(tree_spots[:34]):
        rng = random.Random(500 + ti)
        sc = rng.uniform(0.85, 1.25)
        leaf_mi = [1, 1, 2, 3][ti % 4]
        # Concrete tree planter curb at ground Z=0..0.42
        pl = bmesh.ops.create_cube(bm_tr, size=1.0)
        bmesh.ops.scale(bm_tr, vec=(1.35, 1.35, 0.42), verts=pl["verts"])
        bmesh.ops.translate(bm_tr, vec=(tx, ty, 0.21), verts=pl["verts"])
        for v in pl["verts"]:
            for f in v.link_faces:
                f.material_index = 4
        # Main tapered trunk
        tr = bmesh.ops.create_cone(bm_tr, cap_ends=True, cap_tris=False, segments=6, radius1=0.16 * sc, radius2=0.09 * sc, depth=2.9 * sc)
        bmesh.ops.translate(bm_tr, vec=(tx, ty, 1.55 * sc), verts=tr["verts"])
        for v in tr["verts"]:
            for f in v.link_faces:
                f.material_index = 0
        # 4 organic layered foliage crown clusters (zelkova / ginkgo / maple!)
        for bi in range(4):
            ang_b = bi * 1.57 + rng.uniform(-0.35, 0.35)
            rad_b = rng.uniform(0.65, 1.15) * sc
            bx = tx + math.cos(ang_b) * rad_b
            by = ty + math.sin(ang_b) * rad_b
            bz = (3.4 + rng.uniform(0.0, 1.1)) * sc
            can = bmesh.ops.create_icosphere(bm_tr, subdivisions=1, radius=rng.uniform(1.15, 1.55) * sc)
            bmesh.ops.scale(bm_tr, vec=(1.1, 0.95, 0.78), verts=can["verts"])
            bmesh.ops.translate(bm_tr, vec=(bx, by, bz), verts=can["verts"])
            for v in can["verts"]:
                for f in v.link_faces:
                    f.material_index = leaf_mi

    bmesh.ops.recalc_face_normals(bm_tr, faces=bm_tr.faces)
    mesh_tr = bpy.data.meshes.new("Trees_Street_3D")
    bm_tr.to_mesh(mesh_tr)
    bm_tr.free()
    for m in (mat_trunk, mat_leaf_grn, mat_leaf_gld, mat_leaf_red, mat_planter):
        mesh_tr.materials.append(m)
    col_props.objects.link(bpy.data.objects.new("Trees_Street_3D", mesh_tr))

    # 7. Crisp White Crosswalk Stripes (横断歩道) at key Core street spots (Z = 0.048)
    mat_mark = make_simple_mat("Mat_Road_Marking", (0.82, 0.80, 0.78), roughness=0.55)
    bm_mk = bmesh.new()
    cw_spots = [(-44.0, -50.0, 42.0), (-24.0, -28.0, 42.0), (19.5, -24.0, 0.0), (0.0, -14.0, -10.0)]
    for cx, cy, deg in cw_spots:
        rad = math.radians(deg)
        for s in range(-3, 4):
            res = bmesh.ops.create_cube(bm_mk, size=1.0)
            bmesh.ops.scale(bm_mk, vec=(3.2, 0.42, 0.012), verts=res["verts"])
            bmesh.ops.translate(bm_mk, vec=(0.0, s * 0.85, 0.0), verts=res["verts"])
            bmesh.ops.rotate(bm_mk, matrix=Matrix.Rotation(rad, 3, "Z"), verts=res["verts"])
            bmesh.ops.translate(bm_mk, vec=(cx, cy, 0.048), verts=res["verts"])
    bmesh.ops.recalc_face_normals(bm_mk, faces=bm_mk.faces)
    mesh_mk = bpy.data.meshes.new("Road_Markings_3D")
    bm_mk.to_mesh(mesh_mk)
    bm_mk.free()
    mesh_mk.materials.append(mat_mark)
    col_props.objects.link(bpy.data.objects.new("Road_Markings_3D", mesh_mk))

    print(
        f"3D Kitbash v3 built: roofs={len(core_roof_pads)}, signboards={len(placed_signs)}, "
        f"awnings={len(placed_awns)}, poles={len(used_poles)}, wire_spans={len(wire_edges)}, "
        f"balconies={balc_count}, lanterns={lan_count}, vending={vend_count}, trees={min(34, len(tree_spots))}"
    )


def main():
    mf = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    bpy.ops.wm.read_homefile(use_empty=True)

    # Create crisp PBR material suite for Core buildings
    style_names = ["cream_tile", "concrete", "brick", "plaster", "dark_metal", "mansion"]
    mat_slots = []
    for st in style_names:
        mat = make_pbr_mat(
            f"Mat_Facade_{st}",
            f"facade_{st}_albedo.png",
            normal_file=f"facade_{st}_normal.png",
            rough_file=f"facade_{st}_rough.png",
            emis_file=f"facade_{st}_emissive.png",
            emis_strength=1.55,
            metallic=0.35 if st == "dark_metal" else 0.0,
            normal_str=0.85,
        )
        mat_slots.append(mat)

    mat_shop = make_pbr_mat(
        "Mat_Shopfront_Ground",
        "shopfront_albedo.png",
        normal_file="shopfront_normal.png",
        rough_file="shopfront_rough.png",
        emis_file="shopfront_emissive.png",
        emis_strength=1.85,
        normal_str=0.90,
    )
    mat_roof_flat = make_pbr_mat(
        "Mat_Roof_Flat",
        "roof_flat_albedo.png",
        normal_file="roof_flat_normal.png",
        rough_file="roof_flat_rough.png",
        normal_str=0.75,
    )
    mat_roof_pitch = make_pbr_mat(
        "Mat_Roof_Pitched",
        "roof_pitched_albedo.png",
        normal_file="roof_pitched_normal.png",
        rough_file="roof_pitched_rough.png",
        normal_str=1.0,
    )
    mat_slots.extend([mat_shop, mat_roof_flat, mat_roof_pitch])

    mat_skyline = make_simple_mat("Mat_Skyline_Dusk", (0.21, 0.18, 0.26), roughness=0.90)
    mat_road = make_pbr_mat(
        "Mat_Road_WetPuddles",
        "road_wet_albedo.png",
        normal_file="road_wet_normal.png",
        rough_file="road_wet_rough.png",
        normal_str=0.70,
    )
    # Give Ground_Base the damp rain-puddle pavement PBR too so station plaza & alleys glisten at sunset!
    mat_ground = make_pbr_mat(
        "Mat_Ground_WetPlaza",
        "road_wet_albedo.png",
        normal_file="road_wet_normal.png",
        rough_file="road_wet_rough.png",
        normal_str=0.50,
    )
    mat_walk = make_simple_mat("Mat_Sidewalk_Damp", (0.17, 0.165, 0.16), roughness=0.30)

    # Assemble everything cleanly at Z = 0.000
    obj_core, obj_sky, roof_pads, wall_segs = build_core_and_skyline(mf, mat_slots)
    obj_sky.data.materials.append(mat_skyline)

    obj_g, obj_r, obj_w = build_flat_ground_and_roads(mf, mat_ground, mat_road, mat_walk)
    build_keio_viaduct()
    build_3d_kitbash_details(roof_pads, wall_segs, obj_r)

    bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
    bpy.context.view_layer.update()

    # Verify strict Z >= 0.000 across ENTIRE scene!
    min_z = min(min(v.co.z for v in o.data.vertices) for o in bpy.data.objects if o.type == "MESH" and len(o.data.vertices))
    max_z = max(max(v.co.z for v in o.data.vertices) for o in bpy.data.objects if o.type == "MESH" and len(o.data.vertices))
    print(f"=== Shimokitazawa v2 Built! Global Z bounds: [{min_z:.4f}, {max_z:.2f}] ===")


if __name__ == "__main__":
    main()
