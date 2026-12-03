#!/usr/bin/env python3
"""Build Hero Shimokitazawa Minamiguchi Shotengai (Route 1 — Photo-Realistic PBR + Hand-Composed
Hero Street Architecture + Real PLATEAU 2025 Setagaya Outer Skyline) inside Blender 5.3.

Layout (strictly Z = 0.000 ground, symmetric [-260, +260] bounds => zero Box3 offset):
  - Main Street (南口商店街): X = 0, Y in [-56, +56], intimate 6.2m wet asphalt + narrow curbs
  - Iconic Green Steel Entrance Arch ('下北沢南口商店街 / SHIMOKITAZAWA SOUTH ST.') at Y = -20m
  - Keio Inokashira Elevated Viaduct + Station Overpass + 3-Car 1000-Series Train at Y = +18m
  - Suzunari Back Alley (路地裏): Y = -6m, X in [+3.5, +46], ultra-intimate 3.4m lantern alley
  - Outer Context (|X| > 44m or |Y| > 46m): Real PLATEAU 2025 Setagaya LOD2 skyline buildings!
"""

import json
import math
import random
from collections import deque
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

REPO_ROOT = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
MANIFEST_PATH = REPO_ROOT / "raw/plateau_2025/unpacked/manifest.json"
PHOTO_DIR = REPO_ROOT / "raw/plateau_2025/photo_textures"
SIGN_TEX = REPO_ROOT / "raw/plateau_2025/textures/signboards_emissive.png"

GROUND_HALF = 260.0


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


def load_tex(path: Path, colorspace="sRGB"):
    img = bpy.data.images.load(str(path), check_existing=True)
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def make_pbr_mat(name, base_dir: Path, prefix: str, has_emis=False, emis_strength=1.4, normal_str=0.85, metallic=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = get_bsdf(mat)
    bsdf.inputs["Metallic"].default_value = metallic

    ta = nt.nodes.new("ShaderNodeTexImage")
    ta.image = load_tex(base_dir / f"{prefix}_albedo.png", "sRGB")
    nt.links.new(ta.outputs["Color"], bsdf.inputs["Base Color"])

    rp = base_dir / f"{prefix}_rough.png"
    if rp.exists():
        tr = nt.nodes.new("ShaderNodeTexImage")
        tr.image = load_tex(rp, "Non-Color")
        nt.links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])

    np_ = base_dir / f"{prefix}_normal.png"
    if np_.exists():
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = load_tex(np_, "Non-Color")
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_str
        nt.links.new(tn.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if has_emis:
        ep = base_dir / f"{prefix}_emissive.png"
        if ep.exists():
            te = nt.nodes.new("ShaderNodeTexImage")
            te.image = load_tex(ep, "sRGB")
            nt.links.new(te.outputs["Color"], bsdf.inputs["Emission Color"])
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


def add_box(bm, center, size, mat_i=0, rot_z=0.0, rot_y=0.0, uv_layer=None, uv_box_scale=None):
    res = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=res["verts"])
    if abs(rot_y) > 1e-5:
        bmesh.ops.rotate(bm, matrix=Matrix.Rotation(rot_y, 3, "Y"), verts=res["verts"])
    if abs(rot_z) > 1e-5:
        bmesh.ops.rotate(bm, matrix=Matrix.Rotation(rot_z, 3, "Z"), verts=res["verts"])
    bmesh.ops.translate(bm, vec=center, verts=res["verts"])
    seen = set()
    for v in res["verts"]:
        for f in v.link_faces:
            if f in seen:
                continue
            seen.add(f)
            f.material_index = mat_i
            if uv_layer is not None and uv_box_scale is not None:
                f.normal_update()
                n = f.normal
                for l in f.loops:
                    co = l.vert.co
                    if abs(n.z) > 0.6:
                        l[uv_layer].uv = (co.x / uv_box_scale, co.y / uv_box_scale)
                    elif abs(n.x) > abs(n.y):
                        l[uv_layer].uv = (co.y / uv_box_scale, co.z / uv_box_scale)
                    else:
                        l[uv_layer].uv = (co.x / uv_box_scale, co.z / uv_box_scale)
    return res["verts"]


def add_hero_building(
    bm,
    uv_layer,
    x0,
    x1,
    y0,
    y1,
    total_h,
    shop_mat_i,
    upper_mat_i,
    roof_mat_i,
    trim_mat_i,
    shop_faces=("W", "E", "N", "S"),
    u_offset=0.0,
    pitched_roof=False,
    setback=False,
):
    """Build a detailed Shimokitazawa building with:
      - Ground-floor photorealistic shopfront (0 .. 3.6m, exact 1:1 photo framing!)
      - Protruding concrete cornice/fascia ledge between 1F and 2F (Z = 3.55..3.78m)
      - Upper floors (3.78m .. total_h) with real PolyHaven scanned concrete/brick/plaster + windows
      - Real 3D raised roof parapet walls (height 0.55m) or pitched Tokyo gable roof!
      - Optional Tokyo stepped setback upper penthouse floor!
    """
    shop_h = 3.6
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    w, d = (x1 - x0), (y1 - y0)

    def add_wall_quad(pA, pB, z_bot, z_top, mat_i, is_shop=False):
        v0 = bm.verts.new((pA[0], pA[1], z_bot))
        v1 = bm.verts.new((pB[0], pB[1], z_bot))
        v2 = bm.verts.new((pB[0], pB[1], z_top))
        v3 = bm.verts.new((pA[0], pA[1], z_top))
        f = bm.faces.new((v0, v1, v2, v3))
        f.material_index = mat_i
        seg_l = math.hypot(pB[0] - pA[0], pB[1] - pA[1])
        if is_shop:
            # Map photo shopfront cleanly: 1 full 16:9 photo (2 shops) = 8.4m wide x 3.6m tall!
            u0 = u_offset
            u1 = u_offset + seg_l / 8.4
            uvs = [(u0, 0.0), (u1, 0.0), (u1, 1.0), (u0, 1.0)]
        else:
            # Upper facade: 3 bays x 3 floors = 10.2m wide x 9.6m tall!
            u0 = u_offset
            u1 = u_offset + seg_l / 10.2
            v_top = (z_top - z_bot) / 9.6
            uvs = [(u0, 0.0), (u1, 0.0), (u1, v_top), (u0, v_top)]
        for l, uv in zip(f.loops, uvs):
            l[uv_layer].uv = uv

    # 4 perimeter walls (CCW outward facing)
    sides = [
        ("S", (x0, y0), (x1, y0)),
        ("E", (x1, y0), (x1, y1)),
        ("N", (x1, y1), (x0, y1)),
        ("W", (x0, y1), (x0, y0)),
    ]
    for code, pA, pB in sides:
        if code in shop_faces and total_h > 4.2:
            add_wall_quad(pA, pB, 0.0, shop_h, shop_mat_i, is_shop=True)
            add_wall_quad(pA, pB, shop_h, total_h, upper_mat_i, is_shop=False)
        else:
            add_wall_quad(pA, pB, 0.0, total_h, upper_mat_i, is_shop=False)

    # Protruding 3D concrete floor fascia belt at Z = 3.65m (breaks flat box silhouette!)
    add_box(bm, (cx, cy, shop_h + 0.08), (w + 0.24, d + 0.24, 0.22), trim_mat_i, uv_layer=uv_layer, uv_box_scale=4.0)

    # Optional Tokyo setback upper tier (adds authentic layered skyline!)
    top_z = total_h
    if setback and total_h >= 12.0 and w >= 7.0 and d >= 7.0:
        sb_h = 3.4
        sx0, sx1 = x0 + 1.4, x1 - 1.4
        sy0, sy1 = y0 + 1.4, y1 - 1.4
        # Terrace cap at total_h
        add_box(bm, (cx, cy, total_h - 0.08), (w, d, 0.16), roof_mat_i, uv_layer=uv_layer, uv_box_scale=6.0)
        for code, pA, pB in [("S", (sx0, sy0), (sx1, sy0)), ("E", (sx1, sy0), (sx1, sy1)), ("N", (sx1, sy1), (sx0, sy1)), ("W", (sx0, sy1), (sx0, sy0))]:
            add_wall_quad(pA, pB, total_h, total_h + sb_h, upper_mat_i, is_shop=False)
        x0, x1, y0, y1 = sx0, sx1, sy0, sy1
        w, d = x1 - x0, y1 - y0
        top_z = total_h + sb_h

    if pitched_roof and min(w, d) <= 10.5:
        # Pitched Japanese gable roof with overhanging eaves
        ridge_h = min(2.4, min(w, d) * 0.28)
        ov = 0.42
        # Ridge runs along longer axis
        if d >= w:
            p00 = bm.verts.new((x0 - ov, y0 - ov, top_z - 0.05))
            p10 = bm.verts.new((x1 + ov, y0 - ov, top_z - 0.05))
            p11 = bm.verts.new((x1 + ov, y1 + ov, top_z - 0.05))
            p01 = bm.verts.new((x0 - ov, y1 + ov, top_z - 0.05))
            r0 = bm.verts.new((cx, y0 - ov, top_z + ridge_h))
            r1 = bm.verts.new((cx, y1 + ov, top_z + ridge_h))
            rf_faces = [
                bm.faces.new((p00, r0, r1, p01)),
                bm.faces.new((r0, p10, p11, r1)),
                bm.faces.new((p00, p10, r0)),
                bm.faces.new((p11, p01, r1)),
            ]
        else:
            p00 = bm.verts.new((x0 - ov, y0 - ov, top_z - 0.05))
            p10 = bm.verts.new((x1 + ov, y0 - ov, top_z - 0.05))
            p11 = bm.verts.new((x1 + ov, y1 + ov, top_z - 0.05))
            p01 = bm.verts.new((x0 - ov, y1 + ov, top_z - 0.05))
            r0 = bm.verts.new((x0 - ov, cy, top_z + ridge_h))
            r1 = bm.verts.new((x1 + ov, cy, top_z + ridge_h))
            rf_faces = [
                bm.faces.new((p00, p10, r1, r0)),
                bm.faces.new((r0, r1, p11, p01)),
                bm.faces.new((p00, r0, p01)),
                bm.faces.new((p10, p11, r1)),
            ]
        for f in rf_faces:
            f.material_index = roof_mat_i
            for l in f.loops:
                l[uv_layer].uv = (l.vert.co.x / 5.0, l.vert.co.y / 5.0)
    else:
        # Flat roof + real 3D raised parapet rim walls!
        add_box(bm, (cx, cy, top_z - 0.08), (w, d, 0.16), roof_mat_i, uv_layer=uv_layer, uv_box_scale=7.0)
        par_h = 0.58
        par_t = 0.24
        add_box(bm, (cx, y0 + par_t * 0.5, top_z + par_h * 0.5), (w, par_t, par_h), trim_mat_i)
        add_box(bm, (cx, y1 - par_t * 0.5, top_z + par_h * 0.5), (w, par_t, par_h), trim_mat_i)
        add_box(bm, (x0 + par_t * 0.5, cy, top_z + par_h * 0.5), (par_t, d, par_h), trim_mat_i)
        add_box(bm, (x1 - par_t * 0.5, cy, top_z + par_h * 0.5), (par_t, d, par_h), trim_mat_i)

    return top_z


def build_hero_district(mats):
    col_hero = get_col("Hero_Shimokitazawa")
    col_env = get_col("Environment")
    col_props = get_col("Hero_Props_3D")

    bm_bld = bmesh.new()
    uv_bld = bm_bld.loops.layers.uv.new("UVMap")

    # Material index table on Hero_Buildings
    bld_mats = [
        mats["shop_A"],        # 0
        mats["shop_B"],        # 1
        mats["shop_C"],        # 2
        mats["upper_conc"],    # 3
        mats["upper_brick"],   # 4
        mats["upper_plaster"], # 5
        mats["upper_dark"],    # 6
        mats["roof_poly"],     # 7
        mats["trim_conc"],     # 8
    ]

    # Collect street-front building specs for 3D props (balconies, awnings, signs, lanterns, stairs, HVAC!)
    # Format: (x0, x1, y0, y1, h, street_side, shop_idx, upper_idx, pitched, setback)
    hero_lots = []

    # --- 1. MAIN STREET (南口商店街) WEST SIDE (X: -14 .. -3.7, facing East onto X=0 street!) ---
    # Leave gap at Y in [13.5, 22.5] for Keio Viaduct cross-street!
    west_y_spans = [
        (-52, -43, 10.5, 0, 3, False, False),
        (-43, -34, 13.8, 1, 5, False, True),
        (-34, -25,  9.8, 0, 4, True,  False),  # Foreground left right before green arch!
        (-25, -16, 13.4, 2, 3, False, False),  # Right behind green arch!
        (-16,  -7, 10.4, 0, 5, True,  False),
        ( -7,   2, 16.5, 1, 6, False, True),   # Stepped indie complex near station!
        (  2,  12.5, 11.2, 2, 4, False, False),
        # Cross street & Keio viaduct corridor Y = 12.5 .. 23.0
        ( 23.0, 33.0, 14.2, 0, 3, False, True),
        ( 33.0, 43.0, 10.6, 1, 5, True,  False),
        ( 43.0, 52.0, 12.8, 2, 4, False, False),
    ]
    for idx, (ya, yb, h, sh, up, pitch, sb) in enumerate(west_y_spans):
        depth = 10.5 + (idx % 3) * 2.5
        hero_lots.append((-3.75 - depth, -3.75, ya + 0.15, yb - 0.15, h, "E", sh, up, pitch, sb))

    # --- 2. MAIN STREET (南口商店街) EAST SIDE (X: +3.75 .. +15, facing West onto X=0 street!) ---
    # Leave gap at Y in [-7.8, -4.2] for Suzunari Back Alley (路地裏) AND Y in [12.5, 23.0] for Viaduct cross-street!
    east_y_spans = [
        (-52, -42, 12.4, 2, 5, False, False),
        (-42, -33, 10.2, 0, 4, True,  False),
        (-33, -24, 14.5, 1, 3, False, True),   # Foreground right right before green arch!
        (-24, -15,  9.6, 0, 5, True,  False),  # Right behind green arch!
        (-15,  -7.9, 13.2, 2, 6, False, False),# Corner of Suzunari Back Alley!
        # Back Alley mouth Y = -7.9 .. -4.1!
        ( -4.1,  4.2, 11.8, 0, 4, False, False),# Corner north of Back Alley!
        (  4.2, 12.5, 16.2, 1, 3, False, True),
        # Viaduct cross street Y = 12.5 .. 23.0
        ( 23.0, 32.5, 13.6, 2, 5, False, False),
        ( 32.5, 42.5, 11.0, 0, 4, True,  False),
        ( 42.5, 52.0, 15.0, 1, 3, False, True),
    ]
    for idx, (ya, yb, h, sh, up, pitch, sb) in enumerate(east_y_spans):
        depth = 10.0 + ((idx + 1) % 3) * 2.2
        hero_lots.append((3.75, 3.75 + depth, ya + 0.15, yb - 0.15, h, "W", sh, up, pitch, sb))

    # --- 3. SUZUNARI BACK ALLEY (路地裏: Y = -6.0m, 3.4m wide -> walls at Y=-7.8 and Y=-4.2, X=+14..+46) ---
    alley_x_spans = [
        (14.5, 22.0, 9.8,  1, 4, True,  False),
        (22.0, 29.5, 12.2, 0, 3, False, False),
        (29.5, 37.5, 9.2,  2, 6, True,  False),
        (37.5, 45.0, 11.4, 1, 5, False, False),
    ]
    for idx, (xa, xb, h, sh, up, pitch, sb) in enumerate(alley_x_spans):
        # South side of alley (facing North)
        hero_lots.append((xa + 0.12, xb - 0.12, -16.5, -7.8, h, "N", sh, up, pitch, sb))
        # North side of alley (facing South)
        h2 = 10.6 + (idx % 2) * 3.0
        hero_lots.append((xa + 0.12, xb - 0.12, -4.2, 4.4, h2, "S", (sh + 1) % 3, 3 + ((up + 1) % 4), not pitch, False))

    # --- 4. UNDER-THE-VIADUCT (ガード下) IZAKAYA / SHOPS & CROSS-STREET BUILDINGS ---
    # Flanking the viaduct cross street at Y = +18m on East & West!
    for side_x in (-1, 1):
        for k, dist in enumerate([16.0, 26.0, 36.0]):
            xa = side_x * dist - 4.5
            xb = side_x * dist + 4.5
            hero_lots.append((min(xa, xb), max(xa, xb), 23.0, 33.5, 11.5 + (k % 2) * 4.5, "S", k % 3, 3 + (k % 4), k == 1, k == 2))
            if side_x < 0:
                hero_lots.append((min(xa, xb), max(xa, xb), 2.5, 12.5, 10.8 + (k % 2) * 3.2, "N", (k + 1) % 3, 3 + ((k + 2) % 4), k == 0, False))

    # --- 5. SECOND-ROW BACKING BUILDINGS (eliminates any sky gaps behind hero facades!) ---
    for side_x in (-1, 1):
        for ya in range(-44, 44, 12):
            if 10 <= ya <= 22:
                continue
            if side_x > 0 and -16 <= ya <= 6:
                continue
            x_in = side_x * 22.0
            x_out = side_x * 38.0
            h_bg = 12.0 + ((abs(ya) + (7 if side_x > 0 else 0)) % 5) * 3.2
            hero_lots.append((min(x_in, x_out), max(x_in, x_out), ya, ya + 11.2, h_bg, "E" if side_x < 0 else "W", 0, 3 + (abs(ya) % 4), False, h_bg > 18))

    # Build all hero buildings & record rooftop pads
    roof_pads = []
    for idx, (x0, x1, y0, y1, h, face, sh, up, pitch, sb) in enumerate(hero_lots):
        shop_faces = ("W", "E", "N", "S")
        top_z = add_hero_building(
            bm_bld, uv_bld, x0, x1, y0, y1, h,
            shop_mat_i=sh, upper_mat_i=up, roof_mat_i=7, trim_mat_i=8,
            shop_faces=shop_faces, u_offset=(idx % 4) * 0.25,
            pitched_roof=pitch, setback=sb,
        )
        if not pitch:
            roof_pads.append((0.5 * (x0 + x1), 0.5 * (y0 + y1), top_z, (x1 - x0) * (y1 - y0), idx))

    bmesh.ops.recalc_face_normals(bm_bld, faces=bm_bld.faces)
    bmesh.ops.triangulate(bm_bld, faces=bm_bld.faces)
    mesh_bld = bpy.data.meshes.new("Buildings_Core_LOD2")
    bm_bld.to_mesh(mesh_bld)
    bm_bld.free()
    for m in bld_mats:
        mesh_bld.materials.append(m)
    obj_core = bpy.data.objects.new("Buildings_Core_LOD2", mesh_bld)
    col_hero.objects.link(obj_core)

    # --- 6. ICONIC GREEN STEEL '下北沢南口商店街 / SHIMOKITAZAWA SOUTH ST.' ENTRANCE ARCH (Y = -20.0m) ---
    bm_arch = bmesh.new()
    uv_arch = bm_arch.loops.layers.uv.new("UVMap")
    arch_y = -20.0
    arch_half_w = 3.55
    arch_h = 6.2
    # Twin green steel vertical truss columns at X = +-3.55
    for sx in (-arch_half_w, arch_half_w):
        add_box(bm_arch, (sx, arch_y, arch_h * 0.5), (0.36, 0.36, arch_h), 0)
        # Decorative white steel collar bands + base plinth
        add_box(bm_arch, (sx, arch_y, 0.45), (0.50, 0.50, 0.90), 1)
        add_box(bm_arch, (sx, arch_y, arch_h - 0.15), (0.48, 0.48, 0.24), 1)
        # Warm glowing globe lamps mounted on both arch pillars!
        g = bmesh.ops.create_icosphere(bm_arch, subdivisions=2, radius=0.22)
        bmesh.ops.translate(bm_arch, vec=(sx * 0.88, arch_y - 0.28, 4.75), verts=g["verts"])
        for v in g["verts"]:
            for f in v.link_faces:
                f.material_index = 2
    # Overhead steel arch frame + top ornamental curve bar
    add_box(bm_arch, (0.0, arch_y, arch_h + 0.55), (arch_half_w * 2.0 + 0.5, 0.42, 0.18), 0)
    add_box(bm_arch, (0.0, arch_y, arch_h - 0.72), (arch_half_w * 2.0 + 0.5, 0.42, 0.18), 0)
    # Double-sided glowing green '下北沢南口商店街 / SHIMOKITAZAWA SOUTH ST.' signboard panel!
    bw_a, bh_a = 6.4, 1.32
    sign_z0, sign_z1 = arch_h - 0.68, arch_h + 0.64
    for sy_off, flip in [(-0.22, False), (0.22, True)]:
        p0 = bm_arch.verts.new((-bw_a * 0.5, arch_y + sy_off, sign_z0))
        p1 = bm_arch.verts.new(( bw_a * 0.5, arch_y + sy_off, sign_z0))
        p2 = bm_arch.verts.new(( bw_a * 0.5, arch_y + sy_off, sign_z1))
        p3 = bm_arch.verts.new((-bw_a * 0.5, arch_y + sy_off, sign_z1))
        f = bm_arch.faces.new((p3, p2, p1, p0) if flip else (p0, p1, p2, p3))
        f.material_index = 3
        uvs = [(1, 1), (0, 1), (0, 0), (1, 0)] if flip else [(0, 0), (1, 0), (1, 1), (0, 1)]
        for l, uv in zip(f.loops, uvs):
            l[uv_arch].uv = uv
    # Underside warm arch spotlights
    for lx in (-2.2, -0.75, 0.75, 2.2):
        add_box(bm_arch, (lx, arch_y, sign_z0 - 0.08), (0.35, 0.22, 0.08), 2)

    bmesh.ops.recalc_face_normals(bm_arch, faces=bm_arch.faces)
    mesh_arch = bpy.data.meshes.new("Shimokita_SouthSt_Arch")
    bm_arch.to_mesh(mesh_arch)
    bm_arch.free()
    mesh_arch.materials.append(mats["arch_green"])
    mesh_arch.materials.append(mats["dark_steel"])
    mesh_arch.materials.append(mats["lamp_glow"])
    mesh_arch.materials.append(mats["arch_sign"])
    col_hero.objects.link(bpy.data.objects.new("Shimokita_SouthSt_Arch", mesh_arch))

    # --- 7. HERO KEIO INOKASHIRA ELEVATED VIADUCT + STATION OVERPASS + 1000-SERIES TRAIN (Y = +18.0m) ---
    bm_v = bmesh.new()
    uv_v = bm_v.loops.layers.uv.new("UVMap")
    vy = 18.0
    deck_z = 6.9
    deck_w = 8.8
    span_len = 260.0
    # Heavy weathered concrete box-girder deck + steel underside ribs
    add_box(bm_v, (0.0, vy, deck_z - 0.65), (span_len, deck_w, 1.35), 0, uv_layer=uv_v, uv_box_scale=8.0)
    for rx in range(-60, 61, 5):
        add_box(bm_v, (float(rx), vy, deck_z - 1.42), (0.28, deck_w - 0.5, 0.26), 1)
    # Acoustic concrete & steel side barriers + rails
    for sy in (-1.0, 1.0):
        add_box(bm_v, (0.0, vy + sy * (deck_w * 0.5 - 0.2), deck_z + 0.68), (span_len, 0.36, 1.38), 0, uv_layer=uv_v, uv_box_scale=8.0)
        add_box(bm_v, (0.0, vy + sy * (deck_w * 0.5 - 0.2), deck_z + 1.50), (span_len, 0.12, 0.30), 1)
    for ry in (-2.2, -1.1, 1.1, 2.2):
        add_box(bm_v, (0.0, vy + ry, deck_z + 0.10), (span_len, 0.12, 0.16), 1)
    # Twin heavy concrete T-piers framing the main street at X = -7.2, +7.2, +-24, +-42...
    for px in (-44.0, -25.0, -7.4, 7.4, 25.0, 44.0):
        for sy in (-2.6, 2.6):
            add_box(bm_v, (px, vy + sy, (deck_z - 1.35) * 0.5), (1.25, 1.25, deck_z - 1.35), 0, uv_layer=uv_v, uv_box_scale=6.0)
        add_box(bm_v, (px, vy, deck_z - 1.55), (1.65, deck_w + 0.6, 0.92), 0, uv_layer=uv_v, uv_box_scale=6.0)
        # Overhead catenary H-portal
        for sy in (-deck_w * 0.48, deck_w * 0.48):
            add_box(bm_v, (px, vy + sy, deck_z + 3.5), (0.28, 0.28, 5.4), 1)
        add_box(bm_v, (px, vy, deck_z + 6.1), (0.28, deck_w + 0.5, 0.34), 1)

    # Shimokitazawa Station Overpass Glass Canopy spanning X = -34 .. -6 (visible in viaduct hero view!)
    st_cx = -20.0
    st_len = 28.0
    add_box(bm_v, (st_cx, vy, deck_z + 4.55), (st_len, deck_w + 2.6, 0.38), 1)
    for sy in (-1.0, 1.0):
        wy = vy + sy * (deck_w * 0.5 + 0.45)
        add_box(bm_v, (st_cx, wy, deck_z + 3.72), (st_len - 0.8, 0.24, 0.26), 1)
        add_box(bm_v, (st_cx, wy, deck_z + 1.55), (st_len - 0.8, 0.24, 0.26), 1)
        add_box(bm_v, (st_cx, vy + sy * (deck_w * 0.5 + 0.34), deck_z + 2.62), (st_len - 1.6, 0.14, 1.9), 2)
        for mx in range(-32, -6, 3):
            add_box(bm_v, (float(mx), wy, deck_z + 2.62), (0.20, 0.28, 2.2), 1)

    # 3-Car Keio Inokashira 1000-Series Train crossing DIRECTLY OVER THE MAIN STREET (X = -8 .. +38)!
    for car_i, cx_t in enumerate([-2.0, 13.6, 29.2]):
        cy_t = vy - 1.65
        add_box(bm_v, (cx_t, cy_t, deck_z + 2.02), (14.8, 2.76, 2.90), 3)
        for sy in (-1.40, 1.40):
            add_box(bm_v, (cx_t, cy_t + sy, deck_z + 1.48), (14.7, 0.06, 0.32), 4)
            for wx in (-5.2, -2.6, 0.0, 2.6, 5.2):
                add_box(bm_v, (cx_t + wx, cy_t + sy, deck_z + 2.34), (1.78, 0.08, 0.98), 2)
        # Front cab headlights on leading car!
        if car_i == 0:
            add_box(bm_v, (cx_t - 7.42, cy_t, deck_z + 2.28), (0.08, 2.15, 0.95), 2)
            add_box(bm_v, (cx_t - 7.42, cy_t, deck_z + 1.42), (0.08, 2.60, 0.36), 4)
        for ax in (-3.6, 3.6):
            add_box(bm_v, (cx_t + ax, cy_t, deck_z + 3.62), (2.8, 1.45, 0.40), 1)

    # Under-the-Viaduct ('ガード下') glowing izakaya stalls tucked neatly under piers at X = -19..-9 and X = +9..+19!
    for gx_c in (-14.5, 14.5):
        add_box(bm_v, (gx_c, vy, 2.1), (9.0, 7.0, 4.2), 0, uv_layer=uv_v, uv_box_scale=6.0)
        # Warm glowing under-bridge shop windows facing south toward viaduct camera
        add_box(bm_v, (gx_c, vy - 3.55, 1.75), (7.6, 0.14, 2.3), 2)
        add_box(bm_v, (gx_c, vy - 3.68, 3.15), (8.2, 0.45, 0.35), 1)

    bmesh.ops.recalc_face_normals(bm_v, faces=bm_v.faces)
    mesh_v = bpy.data.meshes.new("Railway_Viaduct_Keio")
    bm_v.to_mesh(mesh_v)
    bm_v.free()
    for m in (mats["poly_conc"], mats["dark_steel"], mats["station_glow"], mats["train_silver"], mats["train_blue"]):
        mesh_v.materials.append(m)
    col_env.objects.link(bpy.data.objects.new("Railway_Viaduct_Keio", mesh_v))

    # --- 8. CRISP FLAT ASPHALT STREETS + RAISED CURBS + WHITE LANE LINES + CROSSWALKS (NO PURPLE DESERT!) ---
    # Ground_Base spans [-260, +260] at Z = 0.000 (dark urban base under buildings & outer skyline)
    bm_g = bmesh.new()
    bmesh.ops.create_grid(bm_g, x_segments=4, y_segments=4, size=GROUND_HALF)
    uv_g = bm_g.loops.layers.uv.new("UVMap")
    for f in bm_g.faces:
        for l in f.loops:
            l[uv_g].uv = ((l.vert.co.x + GROUND_HALF) / (2 * GROUND_HALF), (l.vert.co.y + GROUND_HALF) / (2 * GROUND_HALF))
    mesh_g = bpy.data.meshes.new("Ground_Base")
    bm_g.to_mesh(mesh_g)
    bm_g.free()
    mesh_g.materials.append(mats["sidewalk_base"])
    col_env.objects.link(bpy.data.objects.new("Ground_Base", mesh_g))

    # Hero wet asphalt road network (Main South St. 6.2m wide + Cross Viaduct St. + Suzunari 3.4m Back Alley!)
    bm_r = bmesh.new()
    uv_r = bm_r.loops.layers.uv.new("UVMap")
    road_strips = [
        # (x0, x1, y0, y1)
        (-3.25,  3.25, -64.0,  64.0),  # Main South Exit Shopping Street (6.5m)
        (-60.0, 60.0,  13.2,  22.6),   # Viaduct Cross Street
        (  3.0, 48.0,  -7.75, -4.25),  # Suzunari Back Alley (3.5m ultra-intimate!)
    ]
    for rx0, rx1, ry0, ry1 in road_strips:
        v0 = bm_r.verts.new((rx0, ry0, 0.032))
        v1 = bm_r.verts.new((rx1, ry0, 0.032))
        v2 = bm_r.verts.new((rx1, ry1, 0.032))
        v3 = bm_r.verts.new((rx0, ry1, 0.032))
        f = bm_r.faces.new((v0, v1, v2, v3))
        for l in f.loops:
            l[uv_r].uv = (l.vert.co.x / 10.0, l.vert.co.y / 10.0)
    bmesh.ops.recalc_face_normals(bm_r, faces=bm_r.faces)
    mesh_r = bpy.data.meshes.new("Roads_PLATEAU_Wet")
    bm_r.to_mesh(mesh_r)
    bm_r.free()
    mesh_r.materials.append(mats["asphalt_poly"])
    col_env.objects.link(bpy.data.objects.new("Roads_PLATEAU_Wet", mesh_r))

    # Crisp 3D Concrete Curbs (縁石), White Street-Edge Lines (白線) & Properly Aligned Crosswalks!
    bm_mk = bmesh.new()
    # Continuous white edge lines along Main South St. (X = +-2.82m)
    for sx in (-2.82, 2.82):
        add_box(bm_mk, (sx, -18.0, 0.042), (0.12, 60.0, 0.01), 0)
        add_box(bm_mk, (sx,  38.0, 0.042), (0.12, 28.0, 0.01), 0)
    # White crosswalk right at the Viaduct intersection (Y = 12.2m, perpendicular to Main Street!)
    for ix in range(-3, 4):
        add_box(bm_mk, (ix * 0.78, 12.4, 0.044), (0.40, 2.6, 0.01), 0)
    # Raised concrete street curbs at X = +-3.45m (Z = 0.0..0.11m)
    for sx in (-3.50, 3.50):
        add_box(bm_mk, (sx, -28.0, 0.055), (0.48, 38.0, 0.11), 1)
        add_box(bm_mk, (sx,   4.0, 0.055), (0.48, 16.0, 0.11), 1)
        add_box(bm_mk, (sx,  38.0, 0.055), (0.48, 28.0, 0.11), 1)
    bmesh.ops.recalc_face_normals(bm_mk, faces=bm_mk.faces)
    mesh_mk = bpy.data.meshes.new("Road_Markings_Curbs_3D")
    bm_mk.to_mesh(mesh_mk)
    bm_mk.free()
    mesh_mk.materials.append(mats["road_white"])
    mesh_mk.materials.append(mats["trim_conc"])
    col_env.objects.link(bpy.data.objects.new("Road_Markings_Curbs_3D", mesh_mk))

    # --- 9. ULTRA-DENSE HERO 3D STREET PROPS (SIGNBOARDS, AWNINGS, BALCONIES, EXT STAIRS, LANTERNS, VENDING, GARMENT RACKS!) ---
    bm_sg = bmesh.new()
    uv_sg = bm_sg.loops.layers.uv.new("UVMap")
    bm_det = bmesh.new()
    det_mats = [
        mats["awning_red"],    # 0
        mats["awning_grn"],    # 1
        mats["awning_navy"],   # 2
        mats["awning_ochre"],  # 3
        mats["dark_steel"],    # 4
        mats["trim_conc"],     # 5
        mats["ac_white"],      # 6
        mats["lantern_red"],   # 7
        mats["lantern_warm"],  # 8
        mats["vend_body"],     # 9
        mats["vend_glow"],     # 10
        mats["wood_dark"],     # 11
    ]

    rng = random.Random(2026)

    def add_signboard(pos, dir_out, tangent, w, h, s_idx):
        ang = math.atan2(dir_out.y, dir_out.x)
        sc = pos + dir_out * (0.28 + w * 0.5)
        verts = add_box(bm_sg, sc, (w, 0.16, h), mat_i=1, rot_z=ang)
        # Mounting metal brackets back to wall
        add_box(bm_sg, pos + dir_out * 0.18 + Vector((0, 0, h * 0.34)), (0.36, 0.06, 0.06), mat_i=1, rot_z=ang)
        add_box(bm_sg, pos + dir_out * 0.18 - Vector((0, 0, h * 0.34)), (0.36, 0.06, 0.06), mat_i=1, rot_z=ang)
        u0 = (s_idx % 4) * 0.25 + 0.01
        u1 = u0 + 0.23
        v0 = (1 - s_idx // 4) * 0.5 + 0.01
        v1 = v0 + 0.48
        seen = set()
        for v in verts:
            for f in v.link_faces:
                if f in seen:
                    continue
                seen.add(f)
                f.normal_update()
                if abs(f.normal.dot(tangent)) > 0.6:
                    f.material_index = 0
                    for l in f.loops:
                        rel = l.vert.co - sc
                        l[uv_sg].uv = (u0 if rel.dot(dir_out) < 0 else u1, v0 if rel.z < 0 else v1)

    def populate_street_frontage(p_wall, dir_out, tangent, length, max_h, seed_i, is_alley=False):
        ang = math.atan2(dir_out.y, dir_out.x)
        r = random.Random(seed_i * 31 + 7)
        # 1) Striped/Colored angled cloth storefront awning + steel support struts at Z=3.15m
        if r.random() < 0.72:
            aw_w = min(length - 0.8, r.uniform(3.4, 5.2))
            aw_depth = 0.85 if is_alley else 1.20
            ac = p_wall + dir_out * (aw_depth * 0.48) + Vector((0, 0, 3.12))
            add_box(bm_det, ac, (aw_depth, aw_w, 0.14), mat_i=r.randint(0, 3), rot_z=ang, rot_y=math.radians(24.0))
            # Side steel support struts
            for st in (-aw_w * 0.45, aw_w * 0.45):
                sp = p_wall + tangent * st + dir_out * (aw_depth * 0.45) + Vector((0, 0, 2.70))
                add_box(bm_det, sp, (aw_depth * 0.9, 0.05, 0.05), mat_i=4, rot_z=ang, rot_y=math.radians(-38.0))

        # 2) Stacked chaotic projecting Japanese neon/lightbox signboards (1 to 2 per building!)
        for k in range(2 if (not is_alley and max_h > 10.5) else 1):
            sz = r.uniform(4.2, min(max_h - 1.4, 9.2)) if k == 0 else r.uniform(6.4, min(max_h - 1.2, 11.5))
            t_off = r.uniform(-length * 0.36, length * 0.36)
            sw = r.uniform(0.55, 0.78) if not is_alley else r.uniform(0.45, 0.60)
            sh = r.uniform(1.9, 3.2) if not is_alley else r.uniform(1.4, 2.2)
            add_signboard(p_wall + tangent * t_off + Vector((0, 0, sz)), dir_out, tangent, sw, sh, (seed_i + k * 3) % 8)

        # 3) 3D Projecting Upper-Floor Balcony + Railings + AC Outdoor Unit (2F/3F)
        if max_h >= 8.5 and not is_alley:
            bw = min(length - 1.4, 4.2)
            for fz in ([4.0, 7.2] if max_h >= 12.0 else [4.0]):
                bc = p_wall + dir_out * 0.46 + Vector((0, 0, fz))
                add_box(bm_det, bc, (0.92, bw, 0.15), mat_i=5, rot_z=ang)
                add_box(bm_det, bc + dir_out * 0.42 + Vector((0, 0, 0.98)), (0.05, bw, 0.05), mat_i=4, rot_z=ang)
                add_box(bm_det, bc + dir_out * 0.42 + Vector((0, 0, 0.50)), (0.04, bw, 0.04), mat_i=4, rot_z=ang)
                for pt in (-bw * 0.48, -bw * 0.16, bw * 0.16, bw * 0.48):
                    add_box(bm_det, bc + dir_out * 0.42 + tangent * pt + Vector((0, 0, 0.50)), (0.04, 0.04, 1.0), mat_i=4, rot_z=ang)
                # AC unit + pipe on balcony
                add_box(bm_det, bc + tangent * (bw * 0.32) + Vector((0, 0, 0.36)), (0.34, 0.74, 0.54), mat_i=6, rot_z=ang)
        elif is_alley:
            # Wall-mounted steel bracket + AC outdoor unit right above alley head height!
            for az in (3.4, 6.2):
                if az < max_h - 1.2:
                    ap = p_wall + tangent * r.uniform(-1.5, 1.5) + dir_out * 0.28 + Vector((0, 0, az))
                    add_box(bm_det, ap, (0.38, 0.76, 0.56), mat_i=6, rot_z=ang)

        # 4) Exterior Steel Escape Staircase (外階段) on selected multi-story buildings!
        if max_h >= 11.0 and (seed_i % 4 == 1) and not is_alley:
            st_base = p_wall + tangent * (length * 0.40) + dir_out * 0.42
            for fl_z in (3.6, 6.8):
                # Landing platform + sloped stair stringer + dark steel railing
                add_box(bm_det, st_base + Vector((0, 0, fl_z)), (0.85, 1.4, 0.12), mat_i=4, rot_z=ang)
                add_box(bm_det, st_base + Vector((0, 0, fl_z - 1.6)) - tangent * 1.1, (0.78, 3.3, 0.14), mat_i=4, rot_z=ang)
                add_box(bm_det, st_base + dir_out * 0.40 + Vector((0, 0, fl_z + 0.5)), (0.05, 1.4, 1.0), mat_i=4, rot_z=ang)

        # 5) Smooth Capped Glowing Red & Warm Japanese Izakaya Lanterns (提灯) hanging under eaves!
        if is_alley or (seed_i % 2 == 0):
            l_mat = 7 if (seed_i % 2 == 0) else 8
            n_lan = 4 if is_alley else 3
            for li in range(n_lan):
                lt = (li - (n_lan - 1) * 0.5) * 0.95
                lp = p_wall + tangent * lt + dir_out * 0.46 + Vector((0, 0, 2.52))
                res = bmesh.ops.create_uvsphere(bm_det, u_segments=12, v_segments=8, radius=0.14)
                bmesh.ops.scale(bm_det, vec=(1.0, 1.0, 1.48), verts=res["verts"])
                bmesh.ops.translate(bm_det, vec=lp, verts=res["verts"])
                for v in res["verts"]:
                    for f in v.link_faces:
                        f.material_index = l_mat
                # Top & bottom dark wooden lantern caps + hanging cord
                add_box(bm_det, lp + Vector((0, 0,  0.20)), (0.14, 0.14, 0.045), mat_i=4, rot_z=ang)
                add_box(bm_det, lp + Vector((0, 0, -0.20)), (0.13, 0.13, 0.040), mat_i=4, rot_z=ang)
                add_box(bm_det, lp + Vector((0, 0,  0.42)), (0.02, 0.02, 0.42),  mat_i=4, rot_z=ang)

        # 6) Street-level Shimokitazawa Clutter: Detailed Vending Machines, A-frame Chalkboards & Thrift Racks!
        if seed_i % 3 == 0:
            vp = p_wall + tangent * (length * 0.34) + dir_out * 0.36 + Vector((0, 0, 0.92))
            add_box(bm_det, vp, (0.64, 1.02, 1.82), mat_i=9, rot_z=ang)
            # Brand header strip (red/blue), 3 glowing recessed beverage shelf rows + dark lower dispenser slot!
            add_box(bm_det, vp + dir_out * 0.325 + Vector((0, 0, 0.78)), (0.04, 0.94, 0.18), mat_i=(0 if seed_i % 2 == 0 else 2), rot_z=ang)
            for row_z in (0.48, 0.24, 0.00):
                add_box(bm_det, vp + dir_out * 0.32 + Vector((0, 0, row_z)), (0.04, 0.86, 0.17), mat_i=10, rot_z=ang)
                add_box(bm_det, vp + dir_out * 0.335 + Vector((0, 0, row_z - 0.10)), (0.03, 0.88, 0.035), mat_i=4, rot_z=ang)
            # Coin slot panel & dark lower pickup bin
            add_box(bm_det, vp + dir_out * 0.325 + Vector((0, 0, -0.52)), (0.05, 0.78, 0.36), mat_i=4, rot_z=ang)
        elif seed_i % 3 == 1:
            # Sidewalk thrift-shop clothing rack + A-frame menu board!
            rp = p_wall - tangent * (length * 0.22) + dir_out * 0.52
            add_box(bm_det, rp + Vector((0, 0, 1.38)), (0.05, 1.45, 0.05), mat_i=4, rot_z=ang)
            add_box(bm_det, rp + Vector((0, 0, 0.96)), (0.34, 1.25, 0.72), mat_i=r.randint(0, 3), rot_z=ang)
            for leg_t in (-0.68, 0.68):
                add_box(bm_det, rp + tangent * leg_t + Vector((0, 0, 0.70)), (0.40, 0.05, 1.40), mat_i=4, rot_z=ang)
            # Wooden A-frame chalkboard stand
            bp = p_wall + tangent * (length * 0.26) + dir_out * 0.55 + Vector((0, 0, 0.52))
            add_box(bm_det, bp, (0.36, 0.55, 0.96), mat_i=11, rot_z=ang)

    # Populate Main Street (West & East frontages) + Suzunari Back Alley (South & North frontages)!
    for idx, (x0, x1, y0, y1, h, face, sh, up, pitch, sb) in enumerate(hero_lots):
        cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
        if abs(x1 - (-3.75)) < 0.2:  # Main Street West wall facing East
            populate_street_frontage(Vector((x1, cy, 0.0)), Vector((1, 0, 0)), Vector((0, 1, 0)), y1 - y0, h, idx, is_alley=False)
        elif abs(x0 - 3.75) < 0.2:   # Main Street East wall facing West
            populate_street_frontage(Vector((x0, cy, 0.0)), Vector((-1, 0, 0)), Vector((0, -1, 0)), y1 - y0, h, idx, is_alley=False)
        elif abs(y1 - (-7.8)) < 0.2 and x0 >= 14.0:  # Back Alley South wall facing North
            populate_street_frontage(Vector((cx, y1, 0.0)), Vector((0, 1, 0)), Vector((-1, 0, 0)), x1 - x0, h, idx, is_alley=True)
        elif abs(y0 - (-4.2)) < 0.2 and x0 >= 14.0:  # Back Alley North wall facing South
            populate_street_frontage(Vector((cx, y0, 0.0)), Vector((0, -1, 0)), Vector((1, 0, 0)), x1 - x0, h, idx, is_alley=True)

    bmesh.ops.recalc_face_normals(bm_sg, faces=bm_sg.faces)
    mesh_sg = bpy.data.meshes.new("Hero_Signboards_3D")
    bm_sg.to_mesh(mesh_sg)
    bm_sg.free()
    mesh_sg.materials.append(mats["signboards"])
    mesh_sg.materials.append(mats["dark_steel"])
    col_props.objects.link(bpy.data.objects.new("Hero_Signboards_3D", mesh_sg))

    bmesh.ops.recalc_face_normals(bm_det, faces=bm_det.faces)
    mesh_det = bpy.data.meshes.new("Hero_Street_Details_3D")
    bm_det.to_mesh(mesh_det)
    bm_det.free()
    for m in det_mats:
        mesh_det.materials.append(m)
    col_props.objects.link(bpy.data.objects.new("Hero_Street_Details_3D", mesh_det))

    # --- 10. TANGLED JAPANESE UTILITY POLES (電柱) & DENSE OVERHEAD POWER LINE WEB (電線) ---
    bm_pl = bmesh.new()
    # Curated curbside utility pole positions framing Main Street & Back Alley!
    main_poles_w = [(-3.35, y) for y in (-44.0, -29.0, -11.0, 5.0, 27.0, 42.0)]
    main_poles_e = [( 3.35, y) for y in (-37.0, -16.0, 0.0, 10.5, 31.0, 45.0)]
    alley_poles  = [(15.5, -7.45), (27.0, -4.55), (39.0, -7.45)]
    all_poles = main_poles_w + main_poles_e + alley_poles

    for pi, (px, py) in enumerate(all_poles):
        # Tapered concrete utility pole (8.8m)
        p = bmesh.ops.create_cone(bm_pl, cap_ends=True, cap_tris=False, segments=8, radius1=0.14, radius2=0.09, depth=8.8)
        bmesh.ops.translate(bm_pl, vec=(px, py, 4.4), verts=p["verts"])
        for v in p["verts"]:
            for f in v.link_faces:
                f.material_index = 0
        # Double steel crossarms at Z=8.2m and Z=7.4m
        add_box(bm_pl, (px, py, 8.2), (1.7, 0.10, 0.10), 1)
        add_box(bm_pl, (px, py, 7.45), (1.4, 0.09, 0.09), 1)
        # Cylindrical transformer drum on alternating poles
        if pi % 2 == 0:
            tr = bmesh.ops.create_cone(bm_pl, cap_ends=True, cap_tris=False, segments=8, radius1=0.22, radius2=0.22, depth=0.78)
            bmesh.ops.translate(bm_pl, vec=(px + (0.28 if px < 0 else -0.28), py, 6.45), verts=tr["verts"])
            for v in tr["verts"]:
                for f in v.link_faces:
                    f.material_index = 1
        # Curved sodium streetlamp arm + glowing lamp head reaching into the street
        inward = 0.72 if px < 0 else -0.72
        if py in (-7.45, -4.55):
            inward = 0.0
        add_box(bm_pl, (px + inward * 0.5, py, 5.15), (abs(inward) + 0.1, 0.06, 0.06), 1)
        g = bmesh.ops.create_icosphere(bm_pl, subdivisions=1, radius=0.20)
        bmesh.ops.translate(bm_pl, vec=(px + inward, py, 5.05), verts=g["verts"])
        for v in g["verts"]:
            for f in v.link_faces:
                f.material_index = 2

    # Tangled multi-tier catenary power line web (both lengthwise along streets AND crisscrossing overhead!)
    wire_pairs = []
    for i in range(len(main_poles_w) - 1):
        wire_pairs.append((main_poles_w[i], main_poles_w[i + 1]))
    for i in range(len(main_poles_e) - 1):
        wire_pairs.append((main_poles_e[i], main_poles_e[i + 1]))
    # Zig-zag crisscrossing cables right across the South St. sunset sky!
    for i in range(min(len(main_poles_w), len(main_poles_e))):
        wire_pairs.append((main_poles_w[i], main_poles_e[i]))
        if i + 1 < len(main_poles_e):
            wire_pairs.append((main_poles_w[i], main_poles_e[i + 1]))
    # Alley overhead tangled wires!
    wire_pairs.append((main_poles_e[1], alley_poles[0]))
    wire_pairs.append((alley_poles[0], alley_poles[1]))
    wire_pairs.append((alley_poles[1], alley_poles[2]))

    for (x1, y1), (x2, y2) in wire_pairs:
        pA = Vector((x1, y1, 8.15))
        pB = Vector((x2, y2, 8.15))
        dv_tot = pB - pA
        if dv_tot.length < 1.0:
            continue
        n_perp = Vector((-dv_tot.y, dv_tot.x, 0.0)).normalized()
        for off_n, off_z, sag in [(-0.48, 0.05, 0.52), (0.0, 0.10, 0.38), (0.48, -0.55, 0.68)]:
            segs = 6
            prev = None
            for s in range(segs + 1):
                t = s / segs
                pt = pA.lerp(pB, t) + n_perp * off_n
                pt.z += off_z - sag * 4.0 * t * (1.0 - t)
                if prev is not None:
                    dv = pt - prev
                    sl = dv.length
                    if sl > 0.05:
                        ang_z = math.atan2(dv.y, dv.x)
                        pitch = -math.asin(max(-0.99, min(0.99, dv.z / sl)))
                        add_box(bm_pl, 0.5 * (prev + pt), (sl + 0.02, 0.036, 0.036), 3, rot_z=ang_z, rot_y=pitch)
                prev = pt

    bmesh.ops.recalc_face_normals(bm_pl, faces=bm_pl.faces)
    mesh_pl = bpy.data.meshes.new("Hero_Poles_Wires_3D")
    bm_pl.to_mesh(mesh_pl)
    bm_pl.free()
    for m in (mats["trim_conc"], mats["dark_steel"], mats["lamp_glow"], mats["wire_black"]):
        mesh_pl.materials.append(m)
    col_props.objects.link(bpy.data.objects.new("Hero_Poles_Wires_3D", mesh_pl))

    # --- 11. ROOFTOP MECHANICAL PROPS & STREET TREES / POTTED PLANTS ---
    bm_rf = bmesh.new()
    for cx, cy, rz, area, idx in roof_pads:
        r = random.Random(900 + idx)
        pw = min(3.8, math.sqrt(area) * 0.28)
        pd = min(3.0, math.sqrt(area) * 0.22)
        ph = r.uniform(1.1, 2.2)
        add_box(bm_rf, (cx + r.uniform(-0.8, 0.8), cy + r.uniform(-0.8, 0.8), rz + ph * 0.5), (pw, pd, ph), 0)
        add_box(bm_rf, (cx - pw * 0.6, cy + 0.4, rz + 0.45), (1.1, 0.8, 0.9), 1)
    bmesh.ops.recalc_face_normals(bm_rf, faces=bm_rf.faces)
    mesh_rf = bpy.data.meshes.new("Hero_Rooftop_HVAC_3D")
    bm_rf.to_mesh(mesh_rf)
    bm_rf.free()
    mesh_rf.materials.append(mats["ac_white"])
    mesh_rf.materials.append(mats["dark_steel"])
    col_props.objects.link(bpy.data.objects.new("Hero_Rooftop_HVAC_3D", mesh_rf))

    # Potted street greenery & corner Japanese trees (smooth subdivisions=2 canopies!)
    bm_tr = bmesh.new()
    potted_spots = [(-3.35, -26.0), (3.35, -23.0), (-3.35, -14.0), (3.35, -9.5), (-3.35, 3.0), (18.5, -7.4), (27.5, -4.6)]
    for pi, (px, py) in enumerate(potted_spots):
        add_box(bm_tr, (px, py, 0.24), (0.52, 0.52, 0.48), 0)
        for bi in range(4):
            ang_p = bi * 1.57
            g = bmesh.ops.create_icosphere(bm_tr, subdivisions=2, radius=0.28)
            bmesh.ops.translate(bm_tr, vec=(px + math.cos(ang_p) * 0.14, py + math.sin(ang_p) * 0.14, 0.66 + (bi % 2) * 0.18), verts=g["verts"])
            for v in g["verts"]:
                for f in v.link_faces:
                    f.material_index = 1

    # Full corner street trees near viaduct intersection & ends of main street
    for ti, (tx, ty, mi) in enumerate([(-6.2, 13.8, 1), (6.2, 13.8, 2), (-5.8, 22.4, 3), (6.4, 22.4, 1), (-4.5, -46.0, 2), (4.5, 45.0, 3)]):
        add_box(bm_tr, (tx, ty, 0.22), (1.3, 1.3, 0.44), 4)
        tr = bmesh.ops.create_cone(bm_tr, cap_ends=True, cap_tris=False, segments=8, radius1=0.16, radius2=0.09, depth=2.9)
        bmesh.ops.translate(bm_tr, vec=(tx, ty, 1.6), verts=tr["verts"])
        for v in tr["verts"]:
            for f in v.link_faces:
                f.material_index = 0
        for bi in range(5):
            ang_b = bi * 1.25 + 0.3
            g = bmesh.ops.create_icosphere(bm_tr, subdivisions=2, radius=1.25)
            bmesh.ops.scale(bm_tr, vec=(1.1, 0.95, 0.76), verts=g["verts"])
            bmesh.ops.translate(bm_tr, vec=(tx + math.cos(ang_b) * 0.85, ty + math.sin(ang_b) * 0.85, 3.6 + (bi % 2) * 0.65), verts=g["verts"])
            for v in g["verts"]:
                for f in v.link_faces:
                    f.material_index = mi
    bmesh.ops.recalc_face_normals(bm_tr, faces=bm_tr.faces)
    mesh_tr = bpy.data.meshes.new("Hero_Trees_Greenery_3D")
    bm_tr.to_mesh(mesh_tr)
    bm_tr.free()
    for m in (mats["wood_dark"], mats["leaf_grn"], mats["leaf_gld"], mats["leaf_red"], mats["trim_conc"]):
        mesh_tr.materials.append(m)
    col_props.objects.link(bpy.data.objects.new("Hero_Trees_Greenery_3D", mesh_tr))

    print(f"Built Hero Shimokitazawa Core ({len(hero_lots)} hero buildings, green South St. arch, Keio viaduct+train, {len(all_poles)} poles, {len(wire_pairs)} wire spans!)")


def build_plateau_outer_skyline(mats):
    """Import real PLATEAU 2025 Setagaya-ku LOD2 buildings outside our hero 96m x 108m core
    so aerial & distant street horizons show authentic Tokyo skyline silhouettes!
    """
    mf = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    R = mf["ecef_to_enu_rot"]
    bm_sky = bmesh.new()
    kept = 0

    for tile in mf["tiles"]:
        rtc = tile["rtc_enu"]
        M = Matrix((
            (R[0][0], R[0][1], R[0][2], rtc[0]),
            (R[1][0], R[1][1], R[1][2], rtc[1]),
            (R[2][0], R[2][1], R[2][2], rtc[2]),
            (0.0, 0.0, 0.0, 1.0),
        ))
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=tile["glb"])
        new_objs = [o for o in bpy.data.objects if o not in before]

        for o in new_objs:
            if o.type != "MESH":
                continue
            bm = bmesh.new()
            bm.from_mesh(o.data)
            bm.transform(M @ o.matrix_world)
            bm.faces.ensure_lookup_table()
            bm.faces.index_update()

            pos_to_faces = {}
            face_keys = []
            for f in bm.faces:
                ks = []
                for v in f.verts:
                    k = (int(round(v.co.x * 10)), int(round(v.co.y * 10)), int(round(v.co.z * 10)))
                    ks.append(k)
                    pos_to_faces.setdefault(k, []).append(f.index)
                face_keys.append(ks)

            visited = [False] * len(bm.faces)
            for sfi in range(len(bm.faces)):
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

                cx, cy = 0.5 * (min_x + max_x), 0.5 * (min_y + max_y)
                if max_z - min_z < 2.0:
                    continue
                # Keep real PLATEAU buildings OUTSIDE our hand-crafted hero zone and inside +-254m!
                if abs(cx) < 46.0 and abs(cy) < 55.0:
                    continue
                if abs(cx) > 252.0 or abs(cy) > 252.0:
                    continue
                kept += 1
                for fi in comp:
                    pts = [
                        (
                            max(-GROUND_HALF, min(GROUND_HALF, v.co.x)),
                            max(-GROUND_HALF, min(GROUND_HALF, v.co.y)),
                            max(0.0, v.co.z - min_z),
                        )
                        for v in bm.faces[fi].verts
                    ]
                    try:
                        bm_sky.faces.new([bm_sky.verts.new(p) for p in pts])
                    except ValueError:
                        pass
            bm.free()
        for o in new_objs:
            bpy.data.objects.remove(o, do_unlink=True)

    bmesh.ops.recalc_face_normals(bm_sky, faces=bm_sky.faces)
    mesh_sky = bpy.data.meshes.new("Buildings_Skyline_PLATEAU")
    bm_sky.to_mesh(mesh_sky)
    bm_sky.free()
    mesh_sky.materials.append(mats["skyline"])
    get_col("PLATEAU_Skyline").objects.link(bpy.data.objects.new("Buildings_Skyline_PLATEAU", mesh_sky))
    print(f"Imported {kept} real PLATEAU 2025 Setagaya outer skyline buildings!")


def main():
    bpy.ops.wm.read_homefile(use_empty=True)

    # Create full photo-realistic + PolyHaven CC0 scanned PBR material library!
    mats = {
        "shop_A":       make_pbr_mat("Mat_PhotoShop_A", PHOTO_DIR, "photo_shop_A", has_emis=True, emis_strength=1.55, normal_str=0.8),
        "shop_B":       make_pbr_mat("Mat_PhotoShop_B", PHOTO_DIR, "photo_shop_B", has_emis=True, emis_strength=1.55, normal_str=0.8),
        "shop_C":       make_pbr_mat("Mat_PhotoShop_C", PHOTO_DIR, "photo_shop_C", has_emis=True, emis_strength=1.55, normal_str=0.8),
        "upper_conc":   make_pbr_mat("Mat_Facade_Concrete", PHOTO_DIR, "upper_concrete", has_emis=True, emis_strength=1.35, normal_str=0.95),
        "upper_brick":  make_pbr_mat("Mat_Facade_Brick",    PHOTO_DIR, "upper_brick",    has_emis=True, emis_strength=1.35, normal_str=1.0),
        "upper_plaster":make_pbr_mat("Mat_Facade_Plaster",  PHOTO_DIR, "upper_plaster",  has_emis=True, emis_strength=1.35, normal_str=0.9),
        "upper_dark":   make_pbr_mat("Mat_Facade_Dark",     PHOTO_DIR, "upper_dark",     has_emis=True, emis_strength=1.40, normal_str=0.95, metallic=0.18),
        "roof_poly":    make_pbr_mat("Mat_Roof_Poly",       PHOTO_DIR, "poly_roof",      has_emis=False, normal_str=0.95),
        "poly_conc":    make_pbr_mat("Mat_Viaduct_Concrete",PHOTO_DIR, "poly_concrete",  has_emis=False, normal_str=0.85),
        "asphalt_poly": make_pbr_mat("Mat_Road_WetAsphalt", PHOTO_DIR, "poly_asphalt",   has_emis=False, normal_str=0.35),
        "sidewalk_base":make_simple_mat("Mat_Ground_Urban", (0.12, 0.12, 0.13), roughness=0.72),
        "skyline":      make_simple_mat("Mat_Skyline_Dusk", (0.22, 0.18, 0.28), roughness=0.90),
        "trim_conc":    make_simple_mat("Mat_Trim_Concrete",(0.48, 0.46, 0.44), roughness=0.78),
        "dark_steel":   make_simple_mat("Mat_Dark_Steel",   (0.14, 0.15, 0.18), roughness=0.38, metallic=0.68),
        "arch_green":   make_simple_mat("Mat_Arch_Green",   (0.08, 0.34, 0.19), roughness=0.42, metallic=0.45),
        "station_glow": make_simple_mat("Mat_Station_Glow", (1.0, 0.88, 0.64), roughness=0.15, emission=(1.0, 0.78, 0.42), emis_strength=2.5),
        "lamp_glow":    make_simple_mat("Mat_Lamp_WarmGlow",(1.0, 0.90, 0.68), roughness=0.18, emission=(1.0, 0.76, 0.38), emis_strength=3.4),
        "train_silver": make_simple_mat("Mat_Train_Silver", (0.76, 0.78, 0.82), roughness=0.26, metallic=0.76),
        "train_blue":   make_simple_mat("Mat_Train_Blue",   (0.12, 0.54, 0.82), roughness=0.34, metallic=0.20),
        "road_white":   make_simple_mat("Mat_Road_White",   (0.84, 0.82, 0.78), roughness=0.62),
        "awning_red":   make_simple_mat("Mat_Awning_Red",   (0.50, 0.11, 0.10), roughness=0.84),
        "awning_grn":   make_simple_mat("Mat_Awning_Grn",   (0.10, 0.30, 0.17), roughness=0.84),
        "awning_navy":  make_simple_mat("Mat_Awning_Navy",  (0.11, 0.17, 0.34), roughness=0.84),
        "awning_ochre": make_simple_mat("Mat_Awning_Ochre", (0.64, 0.40, 0.12), roughness=0.84),
        "ac_white":     make_simple_mat("Mat_AC_Unit",      (0.72, 0.71, 0.68), roughness=0.58),
        "lantern_red":  make_simple_mat("Mat_Lantern_Red",  (0.96, 0.20, 0.12), roughness=0.35, emission=(1.0, 0.24, 0.10), emis_strength=3.0),
        "lantern_warm": make_simple_mat("Mat_Lantern_Warm", (1.0, 0.86, 0.56), roughness=0.35, emission=(1.0, 0.74, 0.36), emis_strength=2.6),
        "vend_body":    make_simple_mat("Mat_Vend_Body",    (0.86, 0.88, 0.90), roughness=0.30, metallic=0.25),
        "vend_glow":    make_simple_mat("Mat_Vend_Glow",    (0.86, 0.96, 1.0), roughness=0.10, emission=(0.72, 0.90, 1.0), emis_strength=3.2),
        "wood_dark":    make_simple_mat("Mat_Wood_Dark",    (0.22, 0.14, 0.09), roughness=0.84),
        "wire_black":   make_simple_mat("Mat_Power_Wire",   (0.03, 0.03, 0.04), roughness=0.65),
        "leaf_grn":     make_simple_mat("Mat_Leaf_Zelkova", (0.14, 0.28, 0.14), roughness=0.72),
        "leaf_gld":     make_simple_mat("Mat_Leaf_Ginkgo",  (0.68, 0.48, 0.12), roughness=0.68),
        "leaf_red":     make_simple_mat("Mat_Leaf_Maple",   (0.56, 0.16, 0.11), roughness=0.70),
    }

    # Arch green sign + vertical neon signboards
    mat_arch_s = bpy.data.materials.new("Mat_Arch_SouthSt_Sign")
    mat_arch_s.use_nodes = True
    nt_a = mat_arch_s.node_tree
    bsdf_a = get_bsdf(mat_arch_s)
    ta_a = nt_a.nodes.new("ShaderNodeTexImage")
    ta_a.image = load_tex(PHOTO_DIR / "arch_south_st.png", "sRGB")
    nt_a.links.new(ta_a.outputs["Color"], bsdf_a.inputs["Base Color"])
    nt_a.links.new(ta_a.outputs["Color"], bsdf_a.inputs["Emission Color"])
    bsdf_a.inputs["Emission Strength"].default_value = 1.65
    bsdf_a.inputs["Roughness"].default_value = 0.35
    mats["arch_sign"] = mat_arch_s

    mat_sg = bpy.data.materials.new("Mat_Signboards_Glow")
    mat_sg.use_nodes = True
    nt_s = mat_sg.node_tree
    bsdf_s = get_bsdf(mat_sg)
    ta_s = nt_s.nodes.new("ShaderNodeTexImage")
    ta_s.image = load_tex(SIGN_TEX, "sRGB")
    nt_s.links.new(ta_s.outputs["Color"], bsdf_s.inputs["Base Color"])
    nt_s.links.new(ta_s.outputs["Color"], bsdf_s.inputs["Emission Color"])
    bsdf_s.inputs["Emission Strength"].default_value = 2.4
    bsdf_s.inputs["Roughness"].default_value = 0.25
    mats["signboards"] = mat_sg

    build_hero_district(mats)
    build_plateau_outer_skyline(mats)

    bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
    bpy.context.view_layer.update()

    # Check exact global Box3 bounds
    xs, ys, zs = [], [], []
    for o in bpy.data.objects:
        if o.type == "MESH" and len(o.data.vertices):
            for v in o.data.vertices:
                xs.append(v.co.x); ys.append(v.co.y); zs.append(v.co.z)
    print(f"=== Hero Shimokitazawa Built! Box3 X=[{min(xs):.2f},{max(xs):.2f}] Y=[{min(ys):.2f},{max(ys):.2f}] Z=[{min(zs):.4f},{max(zs):.2f}] ===")


if __name__ == "__main__":
    main()
