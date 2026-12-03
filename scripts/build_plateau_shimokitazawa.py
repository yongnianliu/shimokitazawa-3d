#!/usr/bin/env python3
"""Assemble PLATEAU 2025 Setagaya-ku (Shimokitazawa) LOD2 buildings + real CityGML roads
+ fitted terrain inside Blender 5.3.

Can be executed via Blender MCP (`exec(open(...).read())`) or Blender CLI.
"""

import json
import math
import xml.etree.ElementTree as ET
from collections import deque
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

REPO_ROOT = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
MANIFEST_PATH = REPO_ROOT / "raw/plateau_2025/unpacked/manifest.json"
ROAD_GML_PATH = REPO_ROOT / "raw/plateau_2025/udx/tran/53393593_tran_6697_op.gml"

CORE_HALF = 140.0     # 280m x 280m full LOD2 textured core
SKYLINE_HALF = 260.0  # 520m x 520m real Tokyo skyline silhouette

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


def make_mat(name, base_color, roughness=0.75, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.get(name)
    if not mat:
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
    bsdf = get_bsdf(mat)
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def split_islands_by_zone(mesh_obj, enu_mat: Matrix, core_half: float, sky_half: float):
    """Transform vertices into ENU and partition connected building islands (grouping
    spatially coincident vertices across UV/normal seams without mutating UVs/normals)
    into (core_mesh, skyline_mesh, base_samples[(x, y, min_z)], counts).
    """
    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    bm.transform(enu_mat @ mesh_obj.matrix_world)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.faces.index_update()

    # Map quantized 3D position -> list of face indices touching that spatial vertex
    # (handles unwelded triangles in glTF/b3dm while preserving UVs and sharp normals)
    pos_to_faces = {}
    face_keys = []
    for f in bm.faces:
        keys = []
        for v in f.verts:
            k = (int(round(v.co.x * 10)), int(round(v.co.y * 10)), int(round(v.co.z * 10)))
            keys.append(k)
            pos_to_faces.setdefault(k, []).append(f.index)
        face_keys.append(keys)

    n_faces = len(bm.faces)
    visited = [False] * n_faces
    face_zone = [None] * n_faces
    base_samples = []
    counts = {"core": 0, "sky": 0, "drop": 0}

    for start_fi in range(n_faces):
        if visited[start_fi]:
            continue
        comp_faces = []
        q = deque([start_fi])
        visited[start_fi] = True
        min_x = min_y = min_z = 1e9
        max_x = max_y = max_z = -1e9

        while q:
            fi = q.popleft()
            comp_faces.append(fi)
            f = bm.faces[fi]
            for v in f.verts:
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

        m = max(abs(cx), abs(cy))
        if m <= core_half:
            zone = "core"
            if height > 1.5:  # real building, not stray roof piece
                base_samples.append((cx, cy, min_z))
        elif m <= sky_half:
            zone = "sky"
            if height > 1.5:
                base_samples.append((cx, cy, min_z))
        else:
            zone = "drop"
        counts[zone] += 1
        for fi in comp_faces:
            face_zone[fi] = zone

    core_idx = {fi for fi, z in enumerate(face_zone) if z == "core"}
    sky_idx = {fi for fi, z in enumerate(face_zone) if z == "sky"}

    def extract_submesh(keep_idx, name_suffix, keep_materials=True):
        if not keep_idx:
            return None
        bm_sub = bm.copy()
        bm_sub.faces.ensure_lookup_table()
        bm_sub.faces.index_update()
        del_faces = [f for f in bm_sub.faces if f.index not in keep_idx]
        if del_faces:
            bmesh.ops.delete(bm_sub, geom=del_faces, context="FACES")
        orphan = [v for v in bm_sub.verts if not v.link_faces]
        if orphan:
            bmesh.ops.delete(bm_sub, geom=orphan, context="VERTS")
        if len(bm_sub.faces) == 0:
            bm_sub.free()
            return None
        mesh_new = bpy.data.meshes.new(f"{mesh_obj.name}_{name_suffix}")
        bm_sub.to_mesh(mesh_new)
        bm_sub.free()
        if keep_materials:
            for m in mesh_obj.data.materials:
                mesh_new.materials.append(m)
        return mesh_new

    core_mesh = extract_submesh(core_idx, "core", keep_materials=True)
    sky_mesh = extract_submesh(sky_idx, "sky", keep_materials=False)
    bm.free()
    return core_mesh, sky_mesh, base_samples, counts


def build_height_interpolator(samples, grid_n=56, half_span=280.0):
    """Build a fast 2D IDW height grid from building base samples (x, y, z)."""
    xs = [s[0] for s in samples]
    ys = [s[1] for s in samples]
    zs = [s[2] for s in samples]
    step = (2.0 * half_span) / (grid_n - 1)
    grid = [[0.0] * grid_n for _ in range(grid_n)]

    for iy in range(grid_n):
        gy = -half_span + iy * step
        for ix in range(grid_n):
            gx = -half_span + ix * step
            # K-nearest / inverse-distance weighted average (power=2, soft eps=25m^2)
            w_sum = 0.0
            z_sum = 0.0
            for sx, sy, sz in samples:
                d2 = (gx - sx) ** 2 + (gy - sy) ** 2
                if d2 < 2500.0:  # within 50m
                    w = 1.0 / (d2 + 36.0)
                    w_sum += w
                    z_sum += w * sz
            if w_sum > 0.0:
                grid[iy][ix] = z_sum / w_sum
            else:
                # Fallback to nearest sample
                best_i = min(range(len(samples)), key=lambda i: (gx - xs[i]) ** 2 + (gy - ys[i]) ** 2)
                grid[iy][ix] = zs[best_i]

    def sample_z(x: float, y: float) -> float:
        fx = (x + half_span) / step
        fy = (y + half_span) / step
        ix = max(0, min(grid_n - 2, int(math.floor(fx))))
        iy = max(0, min(grid_n - 2, int(math.floor(fy))))
        tx = max(0.0, min(1.0, fx - ix))
        ty = max(0.0, min(1.0, fy - iy))
        z00 = grid[iy][ix]
        z10 = grid[iy][ix + 1]
        z01 = grid[iy + 1][ix]
        z11 = grid[iy + 1][ix + 1]
        return (
            z00 * (1 - tx) * (1 - ty)
            + z10 * tx * (1 - ty)
            + z01 * (1 - tx) * ty
            + z11 * tx * ty
        )

    return grid, grid_n, half_span, step, sample_z


def build_plateau_roads(gml_path: Path, origin_ecef, R, sample_z, z_ref: float, half_span: float):
    """Parse real PLATEAU CityGML roads (LOD2 TrafficAreas + LOD1 narrow alleys)
    and drape onto the fitted Shimokitazawa terrain.
    """
    tree = ET.parse(gml_path)
    root = tree.getroot()
    ns = {
        "tran": "http://www.opengis.net/citygml/transportation/2.0",
        "gml": "http://www.opengis.net/gml",
    }

    def ll_to_enu_xy(lat_deg, lon_deg):
        ec = llh_to_ecef(lat_deg, lon_deg, 0.0)
        d = [ec[i] - origin_ecef[i] for i in range(3)]
        e = R[0][0] * d[0] + R[0][1] * d[1] + R[0][2] * d[2]
        n = R[1][0] * d[0] + R[1][1] * d[1] + R[1][2] * d[2]
        return e, n

    bm_road = bmesh.new()
    bm_walk = bmesh.new()

    def add_ring(bm, coords_flat, z_offset):
        pts = []
        for i in range(0, len(coords_flat) - 2, 3):
            e, n = ll_to_enu_xy(coords_flat[i], coords_flat[i + 1])
            pts.append((e, n))
        if len(pts) < 3:
            return False
        # Drop closing duplicate vertex
        if math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 1e-4:
            pts.pop()
        if len(pts) < 3:
            return False
        # Keep if any vertex is inside our district span
        if all(abs(x) > half_span or abs(y) > half_span for x, y in pts):
            return False
        verts = []
        for x, y in pts:
            cx = max(-half_span, min(half_span, x))
            cy = max(-half_span, min(half_span, y))
            z = sample_z(cx, cy) - z_ref + z_offset
            verts.append(bm.verts.new((cx, cy, z)))
        try:
            f = bm.faces.new(verts)
            f.normal_update()
            if f.normal.z < 0:
                f.normal_flip()
            return True
        except ValueError:
            return False

    road_polys = 0
    walk_polys = 0

    for road in root.findall(".//tran:Road", ns):
        tas = road.findall(".//tran:TrafficArea", ns)
        if tas:
            for ta in tas:
                fn = ta.find("tran:function", ns)
                is_sidewalk = fn is not None and fn.text == "2000"
                target_bm = bm_walk if is_sidewalk else bm_road
                z_off = 0.24 if is_sidewalk else 0.16
                for pl in ta.findall(".//tran:lod2MultiSurface//gml:LinearRing/gml:posList", ns):
                    vals = [float(v) for v in pl.text.split()]
                    if add_ring(target_bm, vals, z_off):
                        if is_sidewalk:
                            walk_polys += 1
                        else:
                            road_polys += 1
        else:
            # Narrow Shimokitazawa alleys & shopping streets (LOD1 surface)
            for pl in road.findall("./tran:lod1MultiSurface//gml:LinearRing/gml:posList", ns):
                vals = [float(v) for v in pl.text.split()]
                if add_ring(bm_road, vals, 0.16):
                    road_polys += 1

    # Triangulate concave road polygons cleanly so glTF never glitches
    if len(bm_road.faces) > 0:
        bmesh.ops.triangulate(bm_road, faces=bm_road.faces)
    if len(bm_walk.faces) > 0:
        bmesh.ops.triangulate(bm_walk, faces=bm_walk.faces)

    return bm_road, bm_walk, road_polys, walk_polys


def main():
    mf = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    R = mf["ecef_to_enu_rot"]
    origin_ecef = mf["origin_ecef"]

    bpy.ops.wm.read_homefile(use_empty=True)
    col_core = get_col("PLATEAU_Core_LOD2")
    col_sky = get_col("PLATEAU_Skyline")
    col_env = get_col("Environment")

    mat_skyline = make_mat("Mat_Skyline_Dusk", (0.24, 0.20, 0.28), roughness=0.88)
    mat_untex_core = make_mat("Mat_Core_Plaster", (0.68, 0.64, 0.60), roughness=0.76)
    mat_terrain = make_mat("Mat_Terrain_Urban", (0.13, 0.13, 0.15), roughness=0.52)
    mat_road = make_mat("Mat_Road_WetAsphalt", (0.065, 0.070, 0.085), roughness=0.14)
    mat_sidewalk = make_mat("Mat_Sidewalk_Damp", (0.24, 0.23, 0.22), roughness=0.34)

    all_base_samples = []
    core_objs = []
    sky_objs = []
    total_counts = {"core": 0, "sky": 0, "drop": 0}

    for tile in mf["tiles"]:
        tname = tile["tile"]
        rtc = tile["rtc_enu"]
        M = Matrix((
            (R[0][0], R[0][1], R[0][2], rtc[0]),
            (R[1][0], R[1][1], R[1][2], rtc[1]),
            (R[2][0], R[2][1], R[2][2], rtc[2]),
            (0.0, 0.0, 0.0, 1.0),
        ))

        before_objs = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=tile["glb"])
        new_objs = [o for o in bpy.data.objects if o not in before_objs]

        for o in new_objs:
            if o.type == "MESH":
                # Rename imported images/materials uniquely per tile so merging never collides
                for idx, m in enumerate(o.data.materials):
                    if m:
                        m.name = f"Mat_{tname}_{idx}"
                        bsdf = get_bsdf(m)
                        # Check if material has an image texture
                        has_tex = any(n.type == "TEX_IMAGE" for n in m.node_tree.nodes)
                        if has_tex:
                            # Tune PLATEAU facade/roof material for rainy sunset PBR
                            bsdf.inputs["Roughness"].default_value = 0.68
                            if "Specular IOR Level" in bsdf.inputs:
                                bsdf.inputs["Specular IOR Level"].default_value = 0.42
                            for n in m.node_tree.nodes:
                                if n.type == "TEX_IMAGE" and n.image:
                                    n.image.name = f"Tex_{tname}_{idx}"
                        else:
                            # Untextured roof/back wall -> warm urban concrete/plaster
                            bsdf.inputs["Base Color"].default_value = (0.64, 0.60, 0.57, 1.0)
                            bsdf.inputs["Roughness"].default_value = 0.78

                core_mesh, sky_mesh, samples, counts = split_islands_by_zone(
                    o, M, CORE_HALF, SKYLINE_HALF
                )
                all_base_samples.extend(samples)
                for k in total_counts:
                    total_counts[k] += counts[k]

                if core_mesh:
                    # Replace untextured slot with clean shared plaster material? Keep per-tile mats intact
                    co = bpy.data.objects.new(f"Core_{tname}", core_mesh)
                    col_core.objects.link(co)
                    core_objs.append(co)
                if sky_mesh:
                    sky_mesh.materials.append(mat_skyline)
                    so = bpy.data.objects.new(f"Sky_{tname}", sky_mesh)
                    col_sky.objects.link(so)
                    sky_objs.append(so)

        # Clean up raw imported objects
        for o in new_objs:
            bpy.data.objects.remove(o, do_unlink=True)

    # Determine ground reference elevation near Shimokitazawa Station (median of central buildings)
    center_zs = sorted(z for x, y, z in all_base_samples if abs(x) < 70 and abs(y) < 70)
    z_ref = center_zs[len(center_zs) // 2] if center_zs else min(z for _, _, z in all_base_samples)
    print(f"Station reference Z (WGS84 ellipsoidal): {z_ref:.2f} m (min={min(z for _,_,z in all_base_samples):.2f}, max={max(z for _,_,z in all_base_samples):.2f})")

    # Shift all buildings so station ground level is Z = 0.0
    for o in core_objs + sky_objs:
        for v in o.data.vertices:
            v.co.z -= z_ref
        o.data.update()

    # Build smooth fitted terrain surface (offset -0.25m below fitted building base so roads stay clean above it)
    grid, grid_n, half_span, step, sample_z = build_height_interpolator(
        all_base_samples, grid_n=56, half_span=SKYLINE_HALF + 20.0
    )
    bm_terr = bmesh.new()
    vgrid = [[None] * grid_n for _ in range(grid_n)]
    for iy in range(grid_n):
        gy = -half_span + iy * step
        for ix in range(grid_n):
            gx = -half_span + ix * step
            gz = grid[iy][ix] - z_ref - 0.15
            vgrid[iy][ix] = bm_terr.verts.new((gx, gy, gz))
    for iy in range(grid_n - 1):
        for ix in range(grid_n - 1):
            bm_terr.faces.new((
                vgrid[iy][ix],
                vgrid[iy][ix + 1],
                vgrid[iy + 1][ix + 1],
                vgrid[iy + 1][ix],
            ))
    bmesh.ops.recalc_face_normals(bm_terr, faces=bm_terr.faces)
    mesh_terr = bpy.data.meshes.new("Terrain_Shimokitazawa")
    bm_terr.to_mesh(mesh_terr)
    bm_terr.free()
    mesh_terr.materials.append(mat_terrain)
    obj_terr = bpy.data.objects.new("Terrain_Shimokitazawa", mesh_terr)
    col_env.objects.link(obj_terr)

    # Build real PLATEAU roads & sidewalks draped onto terrain
    bm_road, bm_walk, n_road, n_walk = build_plateau_roads(
        ROAD_GML_PATH, origin_ecef, R, sample_z, z_ref, SKYLINE_HALF + 10.0
    )
    mesh_road = bpy.data.meshes.new("Roads_PLATEAU_Wet")
    bm_road.to_mesh(mesh_road)
    bm_road.free()
    mesh_road.materials.append(mat_road)
    obj_road = bpy.data.objects.new("Roads_PLATEAU_Wet", mesh_road)
    col_env.objects.link(obj_road)

    if len(bm_walk.faces) > 0:
        mesh_walk = bpy.data.meshes.new("Sidewalks_PLATEAU")
        bm_walk.to_mesh(mesh_walk)
        bm_walk.free()
        mesh_walk.materials.append(mat_sidewalk)
        obj_walk = bpy.data.objects.new("Sidewalks_PLATEAU", mesh_walk)
        col_env.objects.link(obj_walk)
    else:
        bm_walk.free()

    # Purge unused orphan images/materials from dropped tiles
    bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)

    # Summary stats
    core_polys = sum(len(o.data.polygons) for o in core_objs)
    sky_polys = sum(len(o.data.polygons) for o in sky_objs)
    used_imgs = [(i.name, i.size[0], i.size[1]) for i in bpy.data.images if i.users > 0]
    print(f"=== PLATEAU Shimokitazawa Assembled ===")
    print(f"Buildings kept: core={total_counts['core']} ({core_polys} polys across {len(core_objs)} meshes), skyline={total_counts['sky']} ({sky_polys} polys), dropped={total_counts['drop']}")
    print(f"Roads draped: carriageways/alleys={n_road} polys, sidewalks={n_walk} polys")
    print(f"Active textures ({len(used_imgs)}): {used_imgs}")


if __name__ == "__main__":
    main()
