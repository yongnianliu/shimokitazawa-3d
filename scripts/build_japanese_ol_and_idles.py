#!/usr/bin/env python3
"""Build:
  1. assets/hero_female.glb — Photorealistic Japanese OL (White tailored button-down shirt,
     fitted black pencil mini-skirt + belt, sculpted slender legs in sheer black stockings,
     glossy black stiletto high heels, East Asian face & tied-back hair)
     with LIVELY 120-frame breathing/weight-shift/head-glance Idle + graceful narrow Walk!
  2. assets/hero_male.glb   — Handsome East Asian Man (Ch31) upgraded with LIVELY 120-frame
     breathing/weight-shift/head-glance Idle + verified graceful Walk!
Exports WITHOUT Draco (100% skin-safe) and re-imports both final .glbs into fresh empty
scenes to render full Front/Back/Idle-A/Idle-B/Walk visual QA images.
"""

import math
import re
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

REPO = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
CHAR_DIR = REPO / "raw/plateau_2025/characters"
OUT_DIR = REPO / "assets"
QA_DIR = REPO / "raw/plateau_2025/verify_assets"
QA_DIR.mkdir(parents=True, exist_ok=True)


def canon_bone(name: str) -> str:
    n = re.sub(r"^mixamorig\d*:", "", name)
    n = re.sub(r"_\d+$", "", n)
    return n


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a, do_unlink=True)
    bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)


def real_character_meshes(objs=None):
    objs = objs if objs is not None else [o for o in bpy.data.objects if o.type == "MESH"]
    return [
        o for o in objs
        if o.type == "MESH"
        and not o.hide_viewport
        and "棱角球" not in o.name
        and "Icosphere" not in o.name
        and len(o.data.vertices) >= 40
    ]


def world_mesh_bbox(objs=None):
    bpy.context.view_layer.update()
    pts = []
    deps = bpy.context.evaluated_depsgraph_get()
    for o in real_character_meshes(objs):
        eo = o.evaluated_get(deps)
        me = eo.to_mesh()
        if me and len(me.vertices) > 0:
            mw = eo.matrix_world
            step = max(1, len(me.vertices) // 4000)
            for i in range(0, len(me.vertices), step):
                pts.append(mw @ me.vertices[i].co)
        eo.to_mesh_clear()
    if not pts:
        return Vector(), Vector()
    return (
        Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
        Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))),
    )


def find_bone_name(arm, key: str) -> str:
    for b in arm.data.bones:
        if canon_bone(b.name) == key:
            return b.name
    raise KeyError(f"Bone {key} not found in {arm.name}")


def make_pbr_mat(name, base_color, roughness=0.72, metallic=0.0, specular=0.35):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular
    return mat


def make_sheer_stocking_mat():
    """Create a realistic sheer black nylon stocking material with a baked 256x256
    cylindrical UV texture (warm skin-through-sheer-nylon down front/back center,
    deepening smoothly to rich silky sheer charcoal along grazing sides)."""
    img = bpy.data.images.new("OL_Stockings_Sheer", width=256, height=256, alpha=False)
    pixels = []
    for y in range(256):
        v = y / 255.0  # 0 = ankle/foot, 1 = upper thigh
        # Slight vertical sheer variation (slightly more opaque at ankle & upper thigh)
        v_sheer = 0.85 + 0.15 * math.sin(v * math.pi)
        for x in range(256):
            u = x / 255.0
            # u=0.0 and u=0.5 are front (-Y) and back (+Y) centers; u=0.25 and u=0.75 are grazing sides
            facing = abs(math.cos(u * 2.0 * math.pi)) ** 1.6
            # Blend between silky charcoal edge and warm skin-through-20D-black center
            skin_r, skin_g, skin_b = 0.44, 0.31, 0.25
            edge_r, edge_g, edge_b = 0.055, 0.050, 0.058
            t = facing * 0.68 * v_sheer
            # Subtle woven micro-sheen
            r = edge_r + (skin_r - edge_r) * t
            g = edge_g + (skin_g - edge_g) * t
            b = edge_b + (skin_b - edge_b) * t
            pixels.extend([r, g, b, 1.0])
    img.pixels.foreach_set(pixels)
    img.pack()

    mat = bpy.data.materials.new("OL_Stockings")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.34
    bsdf.inputs["Metallic"].default_value = 0.04
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.55
    return mat


def make_white_shirt_mat():
    """Crisp Japanese OL white cotton-poplin dress shirt with subtle vertical weave & soft fold shading."""
    img = bpy.data.images.new("OL_WhiteShirt_Poplin", width=256, height=256, alpha=False)
    pixels = []
    for y in range(256):
        for x in range(256):
            # Very subtle micro cotton-poplin texture so it reads crisp & natural, never plastic
            weave = ((x % 2) * 0.008 + (y % 2) * 0.006)
            c = 0.945 - weave
            pixels.extend([c, c + 0.004, c + 0.012, 1.0])
    img.pixels.foreach_set(pixels)
    img.pack()

    mat = bpy.data.materials.new("OL_WhiteShirt")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.72
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.25
    return mat


def create_skinned_mesh_obj(name, arm, parent_obj, mat):
    me = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent_obj
    obj.matrix_world = Matrix.Identity(4)
    obj.data.materials.append(mat)
    # Create all vertex groups matching the armature
    for b in arm.data.bones:
        obj.vertex_groups.new(name=b.name)
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    return obj


def build_sculpted_stocking_legs_and_heels(arm, root_parent, stock_mat, heel_mat, sole_mat):
    """Build two anatomically sculpted slender female legs in sheer black stockings
    plus glossy black pointed-toe stiletto high heels, directly aligned along the
    exact Mixamo Left/Right leg & foot rest bones!"""
    leg_obj = create_skinned_mesh_obj("OL_StockingLegs", arm, root_parent, stock_mat)
    heel_obj = create_skinned_mesh_obj("OL_HighHeels", arm, root_parent, heel_mat)
    heel_obj.data.materials.append(sole_mat)

    bm_leg = bmesh.new()
    uv_leg = bm_leg.loops.layers.uv.new("UVMap")
    leg_weights = []  # list of dict[bone_name -> weight] per vertex

    bm_heel = bmesh.new()
    heel_weights = []

    def bpos(key):
        b = arm.data.bones[find_bone_name(arm, key)]
        return arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local

    for side in ("Left", "Right"):
        sgn = 1.0 if side == "Left" else -1.0
        b_up = find_bone_name(arm, f"{side}UpLeg")
        b_lo = find_bone_name(arm, f"{side}Leg")
        b_ft = find_bone_name(arm, f"{side}Foot")
        b_to = find_bone_name(arm, f"{side}ToeBase")

        hip_h, _ = bpos(f"{side}UpLeg")
        knee_h, _ = bpos(f"{side}Leg")
        ank_h, _ = bpos(f"{side}Foot")
        toe_h, _ = bpos(f"{side}ToeBase")

        # --- 1. ANATOMICAL SLENDER FEMALE LEG IN SHEER BLACK STOCKINGS ---
        # Natural feminine thigh-to-calf curve shifted gently inward so inner thighs never look splayed!
        # Note: -Y is forward (shin/knee front), +Y is backward (calf curve)
        stations = [
            (0.00, 0.068, 0.070,  0.004, -0.015 * sgn),  # Upper thigh tucked cleanly inside skirt
            (0.10, 0.066, 0.068,  0.003, -0.013 * sgn),
            (0.22, 0.062, 0.064,  0.002, -0.010 * sgn),
            (0.32, 0.056, 0.058,  0.000, -0.006 * sgn),  # Lower thigh right below mini-skirt
            (0.42, 0.049, 0.051, -0.002, -0.003 * sgn),  # Above knee
            (0.49, 0.046, 0.048, -0.004, -0.001 * sgn),  # Knee cap
            (0.56, 0.045, 0.047,  0.002,  0.000),        # Below knee
            (0.65, 0.050, 0.055,  0.012,  0.002 * sgn),  # Sculpted feminine calf peak
            (0.74, 0.046, 0.050,  0.010,  0.001 * sgn),
            (0.84, 0.036, 0.039,  0.005,  0.000),        # Lower calf taper
            (0.93, 0.030, 0.033,  0.001,  0.000),        # Slender ankle
            (1.00, 0.031, 0.035, -0.002,  0.000),        # Ankle joint
        ]
        n_seg = 28
        rings = []
        for idx, (t, rx, ry, y_off, x_off) in enumerate(stations):
            if t <= 0.50:
                u = t / 0.50
                center = hip_h.lerp(knee_h, u)
            else:
                u = (t - 0.50) / 0.50
                center = knee_h.lerp(ank_h, u)
            center = center + Vector((x_off, y_off, 0.0))

            # Smooth anatomical Mixamo weights across knee & ankle
            if t < 0.42:
                w = {b_up: 1.0}
            elif t <= 0.56:
                k = (t - 0.42) / 0.14
                k = k * k * (3.0 - 2.0 * k)
                w = {b_up: 1.0 - k, b_lo: k}
            elif t < 0.92:
                w = {b_lo: 1.0}
            else:
                k = (t - 0.92) / 0.08
                w = {b_lo: 1.0 - k, b_ft: k}

            ring = []
            for j in range(n_seg):
                ang = (j / n_seg) * 2.0 * math.pi
                # ang=0 is -Y (front shin), ang=pi/2 is +X, ang=pi is +Y (back calf)
                px = center.x + math.sin(ang) * rx
                py = center.y - math.cos(ang) * ry
                pz = center.z
                v = bm_leg.verts.new((px, py, pz))
                ring.append(v)
                leg_weights.append(w)
            rings.append((t, ring))

        # --- 1b. SMOOTH CONVEX ARCHED INSTEP & FOREFOOT (MONOTONIC FORWARD CURVE — ZERO ANKLE CREASE!) ---
        # Ground plane of her rest feet is z = -1.077
        ground_z = -1.077
        heel_x = ank_h.x
        heel_y = ank_h.y + 0.016
        toe_x = toe_h.x
        toe_y = toe_h.y - 0.048
        # Start strictly forward/downward from ank_h and taper cleanly INSIDE the patent toe box!
        # (u_from_ankle, z_above_ground, rx_half_width, r_front_back, pitch_deg)
        foot_curve = [
            (0.10, 0.088, 0.030, 0.031, 18.0),  # Smooth ankle-to-instep transition
            (0.24, 0.070, 0.030, 0.026, 38.0),  # Convex upper instep arch
            (0.40, 0.050, 0.030, 0.021, 58.0),  # Mid instep curving smoothly into vamp
            (0.56, 0.031, 0.029, 0.016, 74.0),  # Entering patent leather vamp
            (0.72, 0.018, 0.023, 0.010, 86.0),  # Tucked strictly inside pointed toe box!
        ]
        for fi, (fu, z_abv, rx, r_fb, pitch_deg) in enumerate(foot_curve):
            cy = ank_h.y + (toe_y - ank_h.y) * fu
            cx = ank_h.x + (toe_x - ank_h.x) * fu
            cz = ground_z + z_abv
            pr = math.radians(pitch_deg)
            cp, sp = math.cos(pr), math.sin(pr)
            w_ft = {b_ft: 1.0} if fu < 0.60 else {b_ft: 0.70, b_to: 0.30}
            ring = []
            for j in range(n_seg):
                ang = (j / n_seg) * 2.0 * math.pi
                local_f = math.cos(ang) * r_fb
                px = cx + math.sin(ang) * rx
                py = cy - local_f * cp
                pz = cz + local_f * sp
                v = bm_leg.verts.new((px, py, pz))
                ring.append(v)
                leg_weights.append(w_ft)
            rings.append((1.0 + (fi + 1) * 0.02, ring))

        # Cap forefoot cleanly inside toe box
        f_cap = bm_leg.faces.new(rings[-1][1])
        f_cap.smooth = True

        # Connect rings into smooth quads with cylindrical UV (u=0 front center, u=0.25 side, u=0.5 back)
        for ri in range(len(rings) - 1):
            t0, r0 = rings[ri]
            t1, r1 = rings[ri + 1]
            v0_uv = max(0.0, min(1.0, 1.0 - t0))
            v1_uv = max(0.0, min(1.0, 1.0 - t1))
            for j in range(n_seg):
                jn = (j + 1) % n_seg
                f = bm_leg.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
                f.smooth = True
                u0 = j / n_seg
                u1 = (j + 1) / n_seg
                uvs = [(u0, v0_uv), (u1, v0_uv), (u1, v1_uv), (u0, v1_uv)]
                for lp, uv_val in zip(f.loops, uvs):
                    lp[uv_leg].uv = uv_val

        # --- 2. SLEEK GLOSSY BLACK POINTED-TOE STILETTO HIGH HEELS (TIGHTLY ENCLOSING TOE BOX!) ---
        # Slices along foot from heel counter (+Y) to pointed tip (-Y):
        # (frac, half_width, bottom_z, top_z)
        pump_slices = [
            (0.00, 0.029, ground_z + 0.070, ground_z + 0.126),  # Heel counter back hugging Achilles
            (0.14, 0.035, ground_z + 0.062, ground_z + 0.106),  # Ankle cup
            (0.32, 0.035, ground_z + 0.044, ground_z + 0.064),  # Sleek low-cut d'Orsay side scoop
            (0.50, 0.037, ground_z + 0.016, ground_z + 0.048),  # Vamp throat cleanly enclosing instep
            (0.68, 0.037, ground_z + 0.003, ground_z + 0.042),  # Full patent leather ball of foot
            (0.86, 0.026, ground_z + 0.002, ground_z + 0.031),  # Tapered pointed toe box
            (1.00, 0.007, ground_z + 0.004, ground_z + 0.015),  # Sleek pointed tip
        ]
        n_p = 18
        p_rings = []
        for frac, hw, bz, tz in pump_slices:
            cy = heel_y + (toe_y - heel_y) * frac
            cx = heel_x + (toe_x - heel_x) * frac
            cz = 0.5 * (bz + tz)
            hz = 0.5 * (tz - bz)
            w_p = {b_ft: 1.0} if frac < 0.65 else {b_ft: 0.45, b_to: 0.55}
            ring = []
            for j in range(n_p):
                ang = (j / n_p) * 2.0 * math.pi
                # Slightly flattened sole on bottom, domed patent leather upper on top
                sx = math.cos(ang) * hw
                sz = math.sin(ang) * hz
                if sz < 0:
                    sz *= 0.85
                v = bm_heel.verts.new((cx + sx, cy, cz + sz))
                ring.append(v)
                heel_weights.append(w_p)
            p_rings.append((frac, ring))

        for ri in range(len(p_rings) - 1):
            frac0, r0 = p_rings[ri]
            _, r1 = p_rings[ri + 1]
            for j in range(n_p):
                jn = (j + 1) % n_p
                f = bm_heel.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
                f.smooth = True
                # Bottom sole gets classic deep crimson-black outsole material (slot 1)!
                ang_mid = ((j + 0.5) / n_p) * 2.0 * math.pi
                f.material_index = 1 if (math.sin(ang_mid) < -0.55 and frac0 > 0.12) else 0

        # Cap back & pointed toe tip
        bm_heel.faces.new(list(reversed(p_rings[0][1]))).smooth = True
        bm_heel.faces.new(p_rings[-1][1]).smooth = True

        # 2b) Slender 7.5cm glossy black stiletto heel spike under heel counter!
        st_top_z = ground_z + 0.072
        st_bot_z = ground_z
        st_y = heel_y - 0.014
        st_x = heel_x
        st_rings = []
        for s_frac, sr in [(0.0, 0.015), (0.35, 0.0095), (0.75, 0.0072), (1.0, 0.0068)]:
            sz = st_top_z + (st_bot_z - st_top_z) * s_frac
            sy = st_y + s_frac * 0.004
            ring = []
            for j in range(12):
                ang = (j / 12) * 2.0 * math.pi
                v = bm_heel.verts.new((st_x + math.cos(ang) * sr, sy + math.sin(ang) * sr, sz))
                ring.append(v)
                heel_weights.append({b_ft: 1.0})
            st_rings.append(ring)
        for ri in range(len(st_rings) - 1):
            r0, r1 = st_rings[ri], st_rings[ri + 1]
            for j in range(12):
                jn = (j + 1) % 12
                f = bm_heel.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
                f.smooth = True
                f.material_index = 0
        bm_heel.faces.new(st_rings[-1]).smooth = True

    bmesh.ops.recalc_face_normals(bm_leg, faces=bm_leg.faces)
    bm_leg.to_mesh(leg_obj.data)
    bm_leg.free()
    for vi, wdict in enumerate(leg_weights):
        for bn, wv in wdict.items():
            if wv > 1e-4:
                leg_obj.vertex_groups[bn].add([vi], wv, "REPLACE")

    bmesh.ops.recalc_face_normals(bm_heel, faces=bm_heel.faces)
    bm_heel.to_mesh(heel_obj.data)
    bm_heel.free()
    for vi, wdict in enumerate(heel_weights):
        for bn, wv in wdict.items():
            if wv > 1e-4:
                heel_obj.vertex_groups[bn].add([vi], wv, "REPLACE")

    return leg_obj, heel_obj


def build_ol_white_shirt_and_skirt(arm, body_obj, root_parent, shirt_mat, skirt_mat, belt_mat, buckle_mat, button_mat):
    """Build:
    1) Tailored crisp white OL button-down blouse (derived cleanly from body_obj torso + sleeves
       with open V-neck collar lapels, front button placket + pearl buttons, and cuffs!)
       Inherits 100% exact Mixamo vertex weights directly from body_obj!
    2) Fitted high-waisted black OL pencil mini-skirt + slim leather belt + gold buckle
       (skinned cleanly via analytical Hips + UpLeg weights for smooth stride with zero clipping!)."""

    # --- 1. CRISP WHITE TAILORED DRESS SHIRT (DUPLICATED FROM BODY TORSO + SLEEVES) ---
    shirt_obj = body_obj.copy()
    shirt_obj.data = body_obj.data.copy()
    shirt_obj.name = "OL_WhiteShirt_Mesh"
    bpy.context.scene.collection.objects.link(shirt_obj)
    shirt_obj.data.materials.clear()
    shirt_obj.data.materials.append(shirt_mat)

    # Remove every vertex outside the tailored long-sleeve OL blouse zone!
    # Keep: torso z in [0.025, 0.312] (with clean V-neck chest opening on front -Y!)
    #       plus sleeves along LeftArm/LeftForeArm & RightArm/RightForeArm down to wrists!
    mw = shirt_obj.matrix_world
    b_lhand = arm.matrix_world @ arm.data.bones[find_bone_name(arm, "LeftHand")].head_local
    b_rhand = arm.matrix_world @ arm.data.bones[find_bone_name(arm, "RightHand")].head_local
    b_lsh   = arm.matrix_world @ arm.data.bones[find_bone_name(arm, "LeftArm")].head_local
    b_rsh   = arm.matrix_world @ arm.data.bones[find_bone_name(arm, "RightArm")].head_local

    bm = bmesh.new()
    bm.from_mesh(shirt_obj.data)
    bm.verts.ensure_lookup_table()
    to_del = []
    for v in bm.verts:
        wp = mw @ v.co
        # Check if vertex is on arms (extend sleeve deeply into cuff so zero gap at wrist!)
        is_arm = (abs(wp.x) > 0.115) and (wp.z > b_lhand.z + 0.008) and (wp.z < 0.332)
        # Keep torso tucked deeply inside waist belt (z >= 0.042) up to collar (z <= 0.335)
        is_torso = (abs(wp.x) <= 0.160) and (0.042 <= wp.z <= 0.335)
        # Clean tailored V-neck collar cutout on front chest (-Y side)
        if is_torso and wp.y < 0.015 and wp.z > 0.220:
            v_width = 0.048 * ((wp.z - 0.220) / 0.115)
            if abs(wp.x) < v_width:
                is_torso = False
        if wp.z > 0.335:
            is_torso = False
            is_arm = False
        if not (is_torso or is_arm):
            to_del.append(v)

    bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    loc_scale = max(mw.to_scale().x, 1e-5)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0035 / loc_scale)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    for v in bm.verts:
        wp = mw @ v.co
        if wp.z < 0.118 and abs(wp.x) <= 0.155:
            # Taper strictly inward at waist so white shirt tucks RAZOR-CLEANLY inside the black belt!
            t_w = max(0.0, min(1.0, (wp.z - 0.082) / 0.036))
            push = -0.004 + 0.012 * t_w
        else:
            push = 0.0095 if abs(wp.x) > 0.12 else 0.0080
        v.co += v.normal * (push / loc_scale)
    bm.to_mesh(shirt_obj.data)
    bm.free()

    # Smooth shirt cleanly so crisp cotton poplin drapes like studio cloth (zero jagged cuffs/seams!)
    bpy.context.view_layer.objects.active = shirt_obj
    shirt_obj.select_set(True)
    sm = shirt_obj.modifiers.new("SmoothShirt", "SMOOTH")
    sm.factor = 0.50
    sm.iterations = 10
    bpy.ops.object.modifier_move_to_index(modifier=sm.name, index=0)
    bpy.ops.object.modifier_apply(modifier=sm.name)
    shirt_obj.select_set(False)

    # --- 1b. CRISP 3D COLLAR LAPELS, BUTTON PLACKET, PEARL BUTTONS & CUFFS ---
    detail_obj = create_skinned_mesh_obj("OL_ShirtDetails", arm, root_parent, shirt_mat)
    detail_obj.data.materials.append(button_mat)
    bm_d = bmesh.new()
    d_weights = []
    b_sp2 = find_bone_name(arm, "Spine2")
    b_nk  = find_bone_name(arm, "Neck")
    b_lfa = find_bone_name(arm, "LeftForeArm")
    b_rfa = find_bone_name(arm, "RightForeArm")

    # Folded tailored Japanese OL pointed shirt collar around neck (clean white wrap, covers back neck cleanly!)
    collar_pts = []
    n_col = 28
    for i in range(n_col + 1):
        u = i / n_col
        ang = -0.82 * math.pi + u * (1.64 * math.pi)  # 0 = +Y (back), ±0.82pi = front V-neck
        rx_in, ry_in = 0.052, 0.056
        rx_out, ry_out = 0.096, 0.088
        front_factor = max(0.0, -math.cos(ang))
        z_base = 0.340 - front_factor * 0.056
        z_tip  = 0.296 - front_factor * 0.068
        x_in  = math.sin(ang) * rx_in
        y_in  = 0.010 + math.cos(ang) * ry_in
        x_out = math.sin(ang) * rx_out
        y_out = 0.010 + math.cos(ang) * ry_out
        v_in  = bm_d.verts.new((x_in, y_in, z_base))
        v_out = bm_d.verts.new((x_out, y_out, z_tip))
        collar_pts.append((v_in, v_out))
        w_col = {b_sp2: 0.72, b_nk: 0.28}
        d_weights.extend([w_col, w_col])

    for i in range(n_col):
        a0, b0 = collar_pts[i]
        a1, b1 = collar_pts[i + 1]
        f = bm_d.faces.new((a0, a1, b1, b0))
        f.smooth = True
        f.material_index = 0

    # Sleek tailored white shirt cuffs around both wrists (slim fitted OL dress-shirt cuffs!)
    for side in ("Left", "Right"):
        b_fa = find_bone_name(arm, f"{side}ForeArm")
        b_hd = find_bone_name(arm, f"{side}Hand")
        fa_h = arm.matrix_world @ arm.data.bones[b_fa].head_local
        hd_h = arm.matrix_world @ arm.data.bones[b_hd].head_local
        axis = (hd_h - fa_h).normalized()
        c_top = fa_h.lerp(hd_h, 0.70)
        c_bot = fa_h.lerp(hd_h, 0.94)
        u_vec = axis.cross(Vector((0, 1, 0)))
        if u_vec.length < 1e-3:
            u_vec = axis.cross(Vector((1, 0, 0)))
        u_vec.normalize()
        v_vec = axis.cross(u_vec).normalized()
        c_rings = []
        for pt, cr in [(c_top, 0.035), (c_bot, 0.031)]:
            ring = []
            for j in range(18):
                ang = (j / 18) * 2.0 * math.pi
                p = pt + (u_vec * math.cos(ang) + v_vec * math.sin(ang)) * cr
                ring.append(bm_d.verts.new(p))
                d_weights.append({b_fa: 0.85, b_hd: 0.15})
            c_rings.append(ring)
        for j in range(18):
            jn = (j + 1) % 18
            f = bm_d.faces.new((c_rings[0][j], c_rings[0][jn], c_rings[1][jn], c_rings[1][j]))
            f.smooth = True
            f.material_index = 0

    # 4 tiny glossy pearl buttons down center-front of blouse (z = 0.20, 0.16, 0.12, 0.08)
    for bz, by in [(0.205, -0.114), (0.162, -0.135), (0.118, -0.120), (0.075, -0.100)]:
        ret = bmesh.ops.create_icosphere(bm_d, subdivisions=2, radius=0.0065, matrix=Matrix.Translation((0.0, by, bz)) @ Matrix.Scale(0.45, 4, (0, 1, 0)))
        for v in ret["verts"]:
            d_weights.append({b_sp2: 1.0})
        for f in bm_d.faces:
            if all(v in ret["verts"] for v in f.verts):
                f.material_index = 1
                f.smooth = True

    bmesh.ops.recalc_face_normals(bm_d, faces=bm_d.faces)
    bm_d.to_mesh(detail_obj.data)
    bm_d.free()
    for vi, wd in enumerate(d_weights):
        for bn, wv in wd.items():
            detail_obj.vertex_groups[bn].add([vi], wv, "REPLACE")

    # Add subtle Solidify on collar/cuffs so it has real crisp folded fabric thickness
    bpy.context.view_layer.objects.active = detail_obj
    detail_obj.select_set(True)
    sol = detail_obj.modifiers.new("CollarThick", "SOLIDIFY")
    sol.thickness = 0.004
    bpy.ops.object.modifier_move_to_index(modifier=sol.name, index=0)
    bpy.ops.object.modifier_apply(modifier=sol.name)
    detail_obj.select_set(False)

    # --- 2. REAL ARTIST-MODELED MARVELOUS DESIGNER / STYLE3D BELTED SHORT SKIRT ---
    # Replaces procedural cylinder skirt with genuine tailored Sketchfab Style3DMeta garment!
    b_hip = find_bone_name(arm, "Hips")
    b_sp  = find_bone_name(arm, "Spine")
    b_lup = find_bone_name(arm, "LeftUpLeg")
    b_rup = find_bone_name(arm, "RightUpLeg")

    skirt_blend = CHAR_DIR / "style3d_skirt_raw.blend"
    with bpy.data.libraries.load(str(skirt_blend), link=False) as (df, dt):
        dt.objects = [n for n in df.objects if n.startswith("Object_")]
    sk_parts = [o for o in dt.objects if o is not None and o.type == "MESH"]
    for o in sk_parts:
        bpy.context.scene.collection.objects.link(o)

    # Bake world transforms into each part and join into one clean skinned skirt object
    bpy.ops.object.select_all(action="DESELECT")
    for o in sk_parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = sk_parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(sk_parts) > 1:
        bpy.ops.object.join()
    skirt_obj = bpy.context.view_layer.objects.active
    skirt_obj.name = "OL_BlackPencilSkirt"
    skirt_obj.data.name = "OL_BlackPencilSkirt_Mesh"

    # UV-preserving decimate from 152K -> ~20K crisp triangles (preserves all stitching, pockets, belt & folds!)
    dec_sk = skirt_obj.modifiers.new("DecimateSkirt", "DECIMATE")
    dec_sk.ratio = 0.14
    dec_sk.delimit = {"UV", "SEAM"}
    bpy.ops.object.modifier_apply(modifier=dec_sk.name)

    # Style3D glTF raw meshes have -Y = up (belt at -Y, hem at +Y) and -Z = front (zipper/buckle/pockets);
    # Convert to Blender Z-up facing -Y (her front): (x, y, z)_raw -> (-x, +z, -y)_zup!
    for v in skirt_obj.data.vertices:
        ox, oy, oz = v.co.x, v.co.y, v.co.z
        v.co.x = -ox
        v.co.y = oz
        v.co.z = -oy
    skirt_obj.data.update()

    vs = [v.co for v in skirt_obj.data.vertices]
    mn_x, mx_x = min(v.x for v in vs), max(v.x for v in vs)
    mn_y, mx_y = min(v.y for v in vs), max(v.y for v in vs)
    mn_z, mx_z = min(v.z for v in vs), max(v.z for v in vs)
    cx = 0.5 * (mn_x + mx_x)
    cy = 0.5 * (mn_y + mx_y)
    cur_h = max(mx_z - mn_z, 1e-4)
    cur_w = max(mx_x - mn_x, 1e-4)
    cur_d = max(mx_y - mn_y, 1e-4)

    # Target tailored waist-hugging fit: height 0.435m (z in [-0.325, +0.110]), width 0.372m, depth 0.288m
    sx = 0.372 / cur_w
    sy = 0.288 / cur_d
    sz = 0.435 / cur_h
    for v in skirt_obj.data.vertices:
        v.co.x = (v.co.x - cx) * sx
        v.co.y = (v.co.y - cy) * sy - 0.012
        v.co.z = -0.325 + (v.co.z - mn_z) * sz
    skirt_obj.data.update()

    # Smooth shade & rename main fabric material to OL_BlackSkirt so fitting-room color changer works!
    for p in skirt_obj.data.polygons:
        p.use_smooth = True
    for m in skirt_obj.data.materials:
        if not m:
            continue
        if "uniform_1001" in m.name:
            m.name = "OL_BlackSkirt"
            if m.use_nodes:
                nt = m.node_tree
                bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
                if bsdf:
                    em = bsdf.inputs.get("Emission Color")
                    if em and em.is_linked:
                        for lk in list(em.links):
                            nt.links.remove(lk)
                    if "Emission Strength" in bsdf.inputs:
                        bsdf.inputs["Emission Strength"].default_value = 0.0
                    bsdf.inputs["Roughness"].default_value = 0.46
        elif "buckle" in m.name.lower() or "puller" in m.name.lower() or "slider" in m.name.lower():
            m.name = "OL_GoldBuckle" if "buckle" in m.name.lower() else m.name

    # Parent & bind smooth analytical Mixamo Hips/Spine/UpLeg weights
    skirt_obj.parent = root_parent
    skirt_obj.matrix_world = Matrix.Identity(4)
    for b in arm.data.bones:
        skirt_obj.vertex_groups.new(name=b.name)
    mod_arm = skirt_obj.modifiers.new("Armature", "ARMATURE")
    mod_arm.object = arm

    for vi, v in enumerate(skirt_obj.data.vertices):
        sz_v = v.co.z
        px_v = v.co.x
        if sz_v >= 0.025:
            w = {b_hip: 0.65, b_sp: 0.35}
        elif sz_v >= -0.05:
            w = {b_hip: 1.0}
        else:
            t_hem = min(1.0, (-0.05 - sz_v) / 0.27)
            leg_blend = 0.18 + 0.72 * (t_hem ** 0.85)
            side_l = max(0.0, min(1.0, (px_v / 0.165 + 0.18) / 0.36))
            side_r = 1.0 - side_l
            w = {b_hip: 1.0 - leg_blend, b_lup: leg_blend * side_l, b_rup: leg_blend * side_r}
        for bn, wv in w.items():
            if wv > 1e-4:
                skirt_obj.vertex_groups[bn].add([vi], wv, "REPLACE")

    return shirt_obj, detail_obj, skirt_obj


def bake_lively_breathing_idle(
    arm,
    base_hips_loc: Vector,
    is_female: bool,
    override_arms_from_blend: tuple[Path, int] | None = None,
    base_posture_tweaks: dict[str, Euler] | None = None,
):
    """Create a genuinely ALIVE, seamless 120-frame (5.0s @ 24fps) breathing, weight-shifting,
    gentle head-look-around Idle animation directly on ANY Mixamo armature!
    Zero statue freeze! Seamless loop (f=1 == f=121)."""
    ARM_BONES = {
        "LeftShoulder", "RightShoulder",
        "LeftArm", "RightArm",
        "LeftForeArm", "RightForeArm",
        "LeftHand", "RightHand",
    }
    base_posture_tweaks = base_posture_tweaks or {}
    tweak_mats = {k: e.to_matrix() for k, e in base_posture_tweaks.items()}

    # Optional T-pose arm drop baseline (for T-pose Male Ch31)
    arm_base_deltas = {}
    if override_arms_from_blend is not None:
        ov_path, ov_frame = override_arms_from_blend
        with bpy.data.libraries.load(str(ov_path), link=False) as (df, dt):
            dt.objects = [n for n in df.objects if n in ("Sketchfab_model", "RootNode", "Object_2", "Object_4") or n.endswith(".fbx")]
        loaded = [o for o in dt.objects if o is not None]
        for o in loaded:
            bpy.context.scene.collection.objects.link(o)
        ov_arm = next((o for o in loaded if o.type == "ARMATURE"), None)
        if ov_arm:
            bpy.context.scene.frame_set(ov_frame)
            bpy.context.view_layer.update()
            ov_w = ov_arm.matrix_world.to_3x3().normalized()
            for b in ov_arm.data.bones:
                cb = canon_bone(b.name)
                if cb in ARM_BONES or "Hand" in cb:
                    pb = ov_arm.pose.bones[b.name]
                    r_rest = ov_w @ b.matrix_local.to_3x3().normalized()
                    r_pose = ov_w @ pb.matrix.to_3x3().normalized()
                    arm_base_deltas[cb] = r_pose @ r_rest.inverted()
        for o in loaded:
            if o.name in bpy.data.objects:
                bpy.data.objects.remove(o, do_unlink=True)

    bpy.context.view_layer.update()
    tgt_world_rot = arm.matrix_world.to_3x3().normalized()
    tgt_world_rot_inv = tgt_world_rot.inverted()

    tgt_rest_w = {b.name: (tgt_world_rot @ b.matrix_local.to_3x3().normalized()) for b in arm.data.bones}
    ordered_bones = []
    def visit(b):
        ordered_bones.append(b.name)
        for ch in b.children:
            visit(ch)
    for b in arm.data.bones:
        if b.parent is None:
            visit(b)

    if not arm.animation_data:
        arm.animation_data_create()
    idle_act = bpy.data.actions.new(name="Idle")
    arm.animation_data.action = idle_act

    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)

    tgt_hips = next((pb for pb in arm.pose.bones if canon_bone(pb.name) == "Hips"), None)
    arm_scale = arm.matrix_world.to_scale().z
    bone_rest_3x3 = tgt_hips.bone.matrix_local.to_3x3().normalized()
    right_in_hips = (bone_rest_3x3.inverted() @ (tgt_world_rot_inv @ Vector((1.0, 0.0, 0.0)))) / max(arm_scale, 1e-5)
    up_in_hips    = (bone_rest_3x3.inverted() @ (tgt_world_rot_inv @ Vector((0.0, 0.0, 1.0)))) / max(arm_scale, 1e-5)

    n_frames = 120  # 5.0 seconds @ 24fps — silky seamless loop!
    for f in range(1, n_frames + 1):
        u = (f - 1) / float(n_frames)  # 0.0 .. <1.0
        # 2 natural breaths per 5s (2.5s per breath — clearly visible and super lifelike!)
        breath = math.sin(2.0 * math.pi * 2.0 * u)
        breath_lag = math.sin(2.0 * math.pi * 2.0 * u - 0.55)
        # 1 gentle weight shift & head look-around per 5s
        sway = math.sin(2.0 * math.pi * 1.0 * u)
        sway2 = math.sin(2.0 * math.pi * 1.0 * u + 0.4)
        glance = math.sin(2.0 * math.pi * 1.0 * u - 0.35) + 0.25 * math.sin(2.0 * math.pi * 2.0 * u)

        # Subtle living Hips weight shift + breathing vertical micro-lift
        if tgt_hips is not None:
            dx = sway * (0.016 if is_female else 0.014)
            dz = breath * 0.0055
            tgt_hips.location = base_hips_loc + right_in_hips * dx + up_in_hips * dz
            tgt_hips.keyframe_insert(data_path="location", frame=f)

        # World-space dynamic breathing / weight-shift / head-glance offsets!
        # (+X = Left, -Y = Forward, +Z = Up)
        # Pitch around +X: -angle tilts forward/down, +angle lifts chest/chin upward!
        # Yaw around +Z: +angle turns left, -angle turns right!
        # Roll around +Y: +angle tilts right, -angle tilts left!
        dyn = {
            "Hips":          Euler((math.radians(breath * 0.6), math.radians(sway * 2.2), math.radians(sway * 2.0)), "XYZ"),
            "Spine":         Euler((math.radians(breath * 1.2), math.radians(-sway * 1.8), math.radians(-sway * 1.4)), "XYZ"),
            "Spine1":        Euler((math.radians(breath * 1.8), math.radians(-sway * 1.2), math.radians(-sway * 0.8)), "XYZ"),
            "Spine2":        Euler((math.radians(breath * 2.2), math.radians(sway * 0.6),  math.radians(glance * 1.5)), "XYZ"),
            "Neck":          Euler((math.radians(-breath * 1.2 + sway2 * 1.2), math.radians(glance * 1.6), math.radians(glance * 4.5)), "XYZ"),
            "Head":          Euler((math.radians(-breath * 1.4 + sway2 * 2.2), math.radians(glance * 2.2), math.radians(glance * 7.5)), "XYZ"),
            "LeftShoulder":  Euler((0.0, math.radians(-breath * 2.0), 0.0), "XYZ"),
            "RightShoulder": Euler((0.0, math.radians(+breath * 2.0), 0.0), "XYZ"),
            "LeftArm":       Euler((math.radians(breath_lag * 2.4 + sway * 1.8), math.radians(-breath * 2.2), 0.0), "XYZ"),
            "RightArm":      Euler((math.radians(breath_lag * 2.4 - sway * 1.8), math.radians(+breath * 2.2), 0.0), "XYZ"),
            "LeftForeArm":   Euler((math.radians(-6.0 + breath_lag * 3.0), 0.0, 0.0), "XYZ"),
            "RightForeArm":  Euler((math.radians(-6.0 + breath_lag * 3.0), 0.0, 0.0), "XYZ"),
            "LeftHand":      Euler((math.radians(breath_lag * 3.5), 0.0, math.radians(sway * 2.5)), "XYZ"),
            "RightHand":     Euler((math.radians(breath_lag * 3.5), 0.0, math.radians(-sway * 2.5)), "XYZ"),
            # Gentle weight-shift knee micro-soften so feet stay planted smoothly
            "LeftUpLeg":     Euler((math.radians(-1.5 - sway * 1.2), math.radians(-sway * 1.4), 0.0), "XYZ"),
            "RightUpLeg":    Euler((math.radians(+1.5 + sway * 1.2), math.radians(-sway * 1.4), 0.0), "XYZ"),
            "LeftLeg":       Euler((math.radians(+2.5 + sway * 1.8), 0.0, 0.0), "XYZ"),
            "RightLeg":      Euler((math.radians(+2.5 - sway * 1.8), 0.0, 0.0), "XYZ"),
        }

        for bn in ordered_bones:
            cb = canon_bone(bn)
            if cb == "_rootJoint":
                continue
            tgt_pb = arm.pose.bones[bn]

            delta_w = arm_base_deltas.get(cb, Matrix.Identity(3))
            if cb in tweak_mats:
                delta_w = tweak_mats[cb] @ delta_w
            if cb in dyn:
                delta_w = dyn[cb].to_matrix() @ delta_w

            desired_tgt_pose_w = delta_w @ tgt_rest_w[bn]
            desired_arm_rot = tgt_world_rot_inv @ desired_tgt_pose_w

            bone_rest = tgt_pb.bone.matrix_local.to_3x3().normalized()
            if tgt_pb.parent is not None:
                parent_pose = tgt_pb.parent.matrix.to_3x3().normalized()
                parent_rest = tgt_pb.parent.bone.matrix_local.to_3x3().normalized()
                rest_rel = parent_rest.inverted() @ bone_rest
                basis_rot = (parent_pose @ rest_rel).inverted() @ desired_arm_rot
            else:
                basis_rot = bone_rest.inverted() @ desired_arm_rot

            tgt_pb.rotation_mode = "QUATERNION"
            tgt_pb.rotation_quaternion = basis_rot.to_quaternion().normalized()
            tgt_pb.keyframe_insert(data_path="rotation_quaternion", frame=f)
            bpy.context.view_layer.update()

    return idle_act


def retarget_mixamo_walk(
    tgt_arm,
    src_blend_path: Path,
    base_hips_loc: Vector,
    arm_ref_frame: int | None = None,
    posture_world_tweaks: dict[str, Euler] | None = None,
    arm_swing_damp: float = 1.0,
):
    ARM_BONES = {
        "LeftShoulder", "RightShoulder",
        "LeftArm", "RightArm",
        "LeftForeArm", "RightForeArm",
        "LeftHand", "RightHand",
    }
    posture_world_tweaks = posture_world_tweaks or {}
    tweak_mats = {k: e.to_matrix() for k, e in posture_world_tweaks.items()}

    with bpy.data.libraries.load(str(src_blend_path), link=False) as (df, dt):
        dt.objects = [n for n in df.objects if n in ("Sketchfab_model", "RootNode", "Object_2", "Object_4") or n.endswith(".fbx")]
    loaded = [o for o in dt.objects if o is not None]
    for o in loaded:
        bpy.context.scene.collection.objects.link(o)
    src_arm = next(o for o in loaded if o.type == "ARMATURE")
    bpy.context.view_layer.update()

    src_world_rot = src_arm.matrix_world.to_3x3().normalized()
    tgt_world_rot = tgt_arm.matrix_world.to_3x3().normalized()
    tgt_world_rot_inv = tgt_world_rot.inverted()

    src_by_canon = {}
    src_rest_w = {}
    for b in src_arm.data.bones:
        cb = canon_bone(b.name)
        src_by_canon[cb] = b.name
        src_rest_w[cb] = (src_world_rot @ b.matrix_local.to_3x3().normalized())

    if arm_ref_frame is not None:
        bpy.context.scene.frame_set(arm_ref_frame)
        bpy.context.view_layer.update()
        for b in src_arm.data.bones:
            cb = canon_bone(b.name)
            if cb in ARM_BONES or "Hand" in cb:
                pb = src_arm.pose.bones[b.name]
                src_rest_w[cb] = (src_world_rot @ pb.matrix.to_3x3().normalized())

    tgt_rest_w = {b.name: (tgt_world_rot @ b.matrix_local.to_3x3().normalized()) for b in tgt_arm.data.bones}
    ordered_bones = []
    def visit(b):
        ordered_bones.append(b.name)
        for ch in b.children:
            visit(ch)
    for b in tgt_arm.data.bones:
        if b.parent is None:
            visit(b)

    walk_act = bpy.data.actions.new(name="Walk")
    tgt_arm.animation_data.action = walk_act

    for pb in tgt_arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)

    tgt_hips = next(pb for pb in tgt_arm.pose.bones if canon_bone(pb.name) == "Hips")
    src_hips = src_arm.pose.bones[src_by_canon["Hips"]]
    arm_scale = tgt_arm.matrix_world.to_scale().z
    bone_rest_3x3 = tgt_hips.bone.matrix_local.to_3x3().normalized()
    up_in_hips = (bone_rest_3x3.inverted() @ (tgt_world_rot_inv @ Vector((0.0, 0.0, 1.0)))) / max(arm_scale, 1e-5)

    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    src_hips_z0 = (src_arm.matrix_world @ src_hips.head).z

    for f in range(1, 26):
        bpy.context.scene.frame_set(f)
        bpy.context.view_layer.update()
        dz = ((src_arm.matrix_world @ src_hips.head).z - src_hips_z0) * 0.45
        tgt_hips.location = base_hips_loc + up_in_hips * dz
        tgt_hips.keyframe_insert(data_path="location", frame=f)

        for bn in ordered_bones:
            cb = canon_bone(bn)
            if cb == "_rootJoint" or cb not in src_by_canon:
                continue
            tgt_pb = tgt_arm.pose.bones[bn]
            src_pb = src_arm.pose.bones[src_by_canon[cb]]
            src_pose_w = (src_world_rot @ src_pb.matrix.to_3x3().normalized())
            delta_w = src_pose_w @ src_rest_w[cb].inverted()
            if arm_swing_damp < 0.99 and cb in ("LeftArm", "RightArm", "LeftForeArm", "RightForeArm"):
                q = delta_w.to_quaternion()
                q_id = q.copy(); q_id.identity()
                delta_w = q_id.slerp(q, arm_swing_damp).to_matrix()
            if cb in tweak_mats:
                delta_w = tweak_mats[cb] @ delta_w

            desired_tgt_pose_w = delta_w @ tgt_rest_w[bn]
            desired_arm_rot = tgt_world_rot_inv @ desired_tgt_pose_w
            bone_rest = tgt_pb.bone.matrix_local.to_3x3().normalized()
            if tgt_pb.parent is not None:
                parent_pose = tgt_pb.parent.matrix.to_3x3().normalized()
                parent_rest = tgt_pb.parent.bone.matrix_local.to_3x3().normalized()
                rest_rel = parent_rest.inverted() @ bone_rest
                basis_rot = (parent_pose @ rest_rel).inverted() @ desired_arm_rot
            else:
                basis_rot = bone_rest.inverted() @ desired_arm_rot

            tgt_pb.rotation_mode = "QUATERNION"
            tgt_pb.rotation_quaternion = basis_rot.to_quaternion().normalized()
            tgt_pb.keyframe_insert(data_path="rotation_quaternion", frame=f)
            bpy.context.view_layer.update()

    for o in loaded:
        if o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    return walk_act


def push_actions_to_nla(arm, actions):
    if not arm.animation_data:
        arm.animation_data_create()
    arm.animation_data.action = None
    for tr in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(tr)
    for act in actions:
        tr = arm.animation_data.nla_tracks.new()
        tr.name = act.name
        st = tr.strips.new(act.name, int(act.frame_range[0]), act)
        st.name = act.name
    arm.animation_data.action = actions[0]


def build_japanese_ol_female():
    print("\n=== [1/2] Building Japanese OL Female (White Shirt + Short Skirt + Sheer Black Stockings + High Heels + Lively Idle) ===")
    bpy.ops.wm.open_mainfile(filepath=str(CHAR_DIR / "female_asian_raw.blend"))

    for o in list(bpy.data.objects):
        if o.type in ("LIGHT", "CAMERA") or "棱角球" in o.name or "Icosphere" in o.name:
            bpy.data.objects.remove(o, do_unlink=True)

    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    root_parent = arm.parent or next(o for o in bpy.data.objects if o.parent is None)

    # Record her natural Idle hips local height BEFORE clearing action
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    hips_pb = next(pb for pb in arm.pose.bones if canon_bone(pb.name) == "Hips")
    base_hips_loc = hips_pb.location.copy()

    # Clear pose temporarily while modeling & fitting garments in exact REST pose!
    old_act = arm.animation_data.action if arm.animation_data else None
    if arm.animation_data:
        arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()

    # Join original body meshes (Object_7 + Object_8) cleanly into one body mesh
    orig_meshes = real_character_meshes()
    bpy.ops.object.select_all(action="DESELECT")
    for m in orig_meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = orig_meshes[0]
    if len(orig_meshes) > 1:
        bpy.ops.object.join()
    body_obj = bpy.context.view_layer.objects.active
    body_obj.name = "OL_BaseBody"

    # Clean UV-preserving decimate BEFORE sculpting shirt so face stays porcelain-smooth
    mod = body_obj.modifiers.new("DecimateBody", "DECIMATE")
    mod.ratio = 0.36
    mod.delimit = {"UV", "SEAM"}
    bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
    bpy.ops.object.modifier_apply(modifier=mod.name)

    # Materials for the Japanese OL outfit (rich deep black skirt vs crisp bright white shirt!)
    shirt_mat  = make_white_shirt_mat()
    button_mat = make_pbr_mat("OL_PearlButtons", (0.97, 0.96, 0.93), roughness=0.22, metallic=0.05, specular=0.65)
    skirt_mat  = make_pbr_mat("OL_BlackSkirt",   (0.016, 0.017, 0.022), roughness=0.72, metallic=0.0, specular=0.22)
    belt_mat   = make_pbr_mat("OL_LeatherBelt",  (0.012, 0.012, 0.015), roughness=0.30, metallic=0.05, specular=0.55)
    buckle_mat = make_pbr_mat("OL_GoldBuckle",   (0.84, 0.70, 0.38), roughness=0.22, metallic=0.88, specular=0.75)
    stock_mat  = make_sheer_stocking_mat()
    heel_mat   = make_pbr_mat("OL_PatentHeels",  (0.015, 0.015, 0.018), roughness=0.12, metallic=0.06, specular=0.90)
    sole_mat   = make_pbr_mat("OL_HeelSole",     (0.38, 0.04, 0.05), roughness=0.30, metallic=0.02, specular=0.50)

    # 1. Build tailored white dress shirt + collar + cuffs + buttons + black pencil mini-skirt + belt
    shirt_obj, detail_obj, skirt_obj = build_ol_white_shirt_and_skirt(
        arm, body_obj, root_parent, shirt_mat, skirt_mat, belt_mat, buckle_mat, button_mat
    )

    # 2. Cleanly strip covered torso/arm skin & ALL original trousers/flip-flops from body_obj!
    #    Keep ONLY: head/neck/hair (z > 0.285), front V-neck collarbone skin (y < 0.02 & z in [0.20, 0.31]),
    #    and exposed hands/wrists (|x| > 0.22 & z in [-0.24, -0.08])! ZERO bleed-through, ZERO ankle scraps!
    mw = body_obj.matrix_world
    b_lhand_z = (arm.matrix_world @ arm.data.bones[find_bone_name(arm, "LeftHand")].head_local).z
    bm = bmesh.new()
    bm.from_mesh(body_obj.data)
    del_verts = []
    for v in bm.verts:
        wp = mw @ v.co
        # Keep head/neck/hair above collar (strip dark shoulder straps!), clean inner collarbone V-neck skin, and hands!
        keep_head_neck = (wp.z >= 0.334) or (wp.z >= 0.305 and abs(wp.x) < 0.056)
        keep_vneck_chest = (0.215 <= wp.z < 0.320) and (wp.y < 0.015) and (abs(wp.x) < 0.044)
        keep_hands = (abs(wp.x) > 0.215) and (b_lhand_z - 0.12 <= wp.z <= b_lhand_z + 0.032)
        if not (keep_head_neck or keep_vneck_chest or keep_hands):
            del_verts.append(v)
    bmesh.ops.delete(bm, geom=del_verts, context="VERTS")
    bm.to_mesh(body_obj.data)
    bm.free()

    # 3. Build anatomically sculpted slender legs in sheer black stockings + glossy black stiletto high heels!
    leg_obj, heel_obj = build_sculpted_stocking_legs_and_heels(arm, root_parent, stock_mat, heel_mat, sole_mat)

    # Disable glowing emissive on her original head/hand Material.001 + resize textures cleanly
    for mat in bpy.data.materials:
        if mat.name == "Material.001" and mat.use_nodes:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                em = bsdf.inputs.get("Emission Color")
                if em and em.is_linked:
                    for lk in list(em.links):
                        mat.node_tree.links.remove(lk)
                if "Emission Strength" in bsdf.inputs:
                    bsdf.inputs["Emission Strength"].default_value = 0.0
                bsdf.inputs["Roughness"].default_value = 0.70

    for im in list(bpy.data.images):
        nl = im.name.lower()
        if "emissive" in nl:
            bpy.data.images.remove(im, do_unlink=True)
            continue
        target = 1024 if ("basecolor" in nl or "diffuse" in nl) else 512
        if im.size[0] > target or im.size[1] > target:
            im.scale(target, target)
            im.pack()

    # 4. Bake LIVELY 120-frame breathing/weight-shift/head-glance Idle + graceful narrow-stance Walk!
    # Poised straight feminine standing stance (parallel slender legs, arms relaxed gracefully by waist!)
    # Graceful straight-legged feminine standing posture (ZERO knock-knees, ZERO duck-splay!)
    female_idle_tuck = {
        "LeftUpLeg":    Euler((0.0, math.radians(+2.6), 0.0), "XYZ"),
        "RightUpLeg":   Euler((0.0, math.radians(-2.6), 0.0), "XYZ"),
        "LeftLeg":      Euler((0.0, math.radians(+1.4), 0.0), "XYZ"),
        "RightLeg":     Euler((0.0, math.radians(-1.4), 0.0), "XYZ"),
        "LeftFoot":     Euler((0.0, math.radians(-3.5), 0.0), "XYZ"),
        "RightFoot":    Euler((0.0, math.radians(+3.5), 0.0), "XYZ"),
        "LeftArm":      Euler((0.0, math.radians(+13.5), 0.0), "XYZ"),
        "RightArm":     Euler((0.0, math.radians(-13.5), 0.0), "XYZ"),
        "LeftForeArm":  Euler((math.radians(-8.0), math.radians(+7.0), 0.0), "XYZ"),
        "RightForeArm": Euler((math.radians(-8.0), math.radians(-7.0), 0.0), "XYZ"),
    }
    idle_act = bake_lively_breathing_idle(
        arm,
        base_hips_loc=base_hips_loc,
        is_female=True,
        override_arms_from_blend=None,
        base_posture_tweaks=female_idle_tuck,
    )
    idle_act.use_fake_user = True

    female_walk_tuck = {
        "LeftUpLeg":    Euler((0.0, math.radians(+9.5), 0.0), "XYZ"),
        "RightUpLeg":   Euler((0.0, math.radians(-9.5), 0.0), "XYZ"),
        "LeftFoot":     Euler((0.0, math.radians(-7.5), 0.0), "XYZ"),
        "RightFoot":    Euler((0.0, math.radians(+7.5), 0.0), "XYZ"),
        "LeftArm":      Euler((0.0, math.radians(+13.0), 0.0), "XYZ"),
        "RightArm":     Euler((0.0, math.radians(-13.0), 0.0), "XYZ"),
        "LeftForeArm":  Euler((math.radians(-10.0), math.radians(+10.0), 0.0), "XYZ"),
        "RightForeArm": Euler((math.radians(-10.0), math.radians(-10.0), 0.0), "XYZ"),
    }
    walk_act = retarget_mixamo_walk(
        arm,
        CHAR_DIR / "male_walk_ref.blend",
        base_hips_loc=base_hips_loc,
        arm_ref_frame=1,
        posture_world_tweaks=female_walk_tuck,
        arm_swing_damp=0.75,
    )
    walk_act.use_fake_user = True

    if old_act and old_act.name not in ("Idle", "Walk"):
        bpy.data.actions.remove(old_act, do_unlink=True)

    push_actions_to_nla(arm, [idle_act, walk_act])

    # Ground heels cleanly at Z=0 in Idle frame 1
    bpy.context.scene.frame_set(1)
    mn, mx = world_mesh_bbox()
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    for r in [o for o in bpy.data.objects if o.parent is None]:
        r.location.x -= cx
        r.location.y -= cy
        r.location.z -= mn.z
    bpy.context.view_layer.update()
    mn2, mx2 = world_mesh_bbox()
    print(f"  Japanese OL grounded bbox: min={tuple(round(v,3) for v in mn2)} max={tuple(round(v,3) for v in mx2)} h={mx2.z-mn2.z:.3f}m")

    out = OUT_DIR / "hero_female.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_yup=True,
        export_skins=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_morph=False,
        export_lights=False,
        export_cameras=False,
        export_image_format="WEBP",
        export_image_quality=84,
        export_draco_mesh_compression_enable=False,
    )
    print(f"  Exported Japanese OL {out.name}: {out.stat().st_size / 1048576:.2f} MB")


def build_male_with_lively_idle():
    print("\n=== [2/2] Updating East Asian Male Protagonist with Lively Breathing Idle + Natural Walk ===")
    bpy.ops.wm.open_mainfile(filepath=str(CHAR_DIR / "male_asian_raw.blend"))

    for o in list(bpy.data.objects):
        if o.type in ("LIGHT", "CAMERA") or "棱角球" in o.name or "Icosphere" in o.name:
            bpy.data.objects.remove(o, do_unlink=True)

    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    hips_pb = next(pb for pb in arm.pose.bones if canon_bone(pb.name) == "Hips")
    base_hips_loc = hips_pb.location.copy()

    old_act = arm.animation_data.action if arm.animation_data else None

    male_idle_tuck = {
        "LeftArm":    Euler((0.0, math.radians(+7.0), 0.0), "XYZ"),
        "RightArm":   Euler((0.0, math.radians(-7.0), 0.0), "XYZ"),
        "LeftUpLeg":  Euler((0.0, math.radians(+2.5), 0.0), "XYZ"),
        "RightUpLeg": Euler((0.0, math.radians(-2.5), 0.0), "XYZ"),
    }
    idle_act = bake_lively_breathing_idle(
        arm,
        base_hips_loc=base_hips_loc,
        is_female=False,
        override_arms_from_blend=(CHAR_DIR / "male_walk_ref.blend", 1),
        base_posture_tweaks=male_idle_tuck,
    )
    idle_act.use_fake_user = True

    male_walk_tuck = {
        "LeftArm":      Euler((0.0, math.radians(+6.0), 0.0), "XYZ"),
        "RightArm":     Euler((0.0, math.radians(-6.0), 0.0), "XYZ"),
        "LeftForeArm":  Euler((math.radians(-4.0), math.radians(+4.0), 0.0), "XYZ"),
        "RightForeArm": Euler((math.radians(-4.0), math.radians(-4.0), 0.0), "XYZ"),
        "LeftUpLeg":    Euler((0.0, math.radians(+3.5), 0.0), "XYZ"),
        "RightUpLeg":   Euler((0.0, math.radians(-3.5), 0.0), "XYZ"),
        "LeftFoot":     Euler((0.0, math.radians(-3.0), 0.0), "XYZ"),
        "RightFoot":    Euler((0.0, math.radians(+3.0), 0.0), "XYZ"),
    }
    walk_act = retarget_mixamo_walk(
        arm,
        CHAR_DIR / "male_walk_ref.blend",
        base_hips_loc=base_hips_loc,
        posture_world_tweaks=male_walk_tuck,
        arm_swing_damp=1.0,
    )
    walk_act.use_fake_user = True

    if old_act and old_act.name not in ("Idle", "Walk"):
        bpy.data.actions.remove(old_act, do_unlink=True)

    push_actions_to_nla(arm, [idle_act, walk_act])

    bpy.context.scene.frame_set(1)
    mn, mx = world_mesh_bbox()
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    for r in [o for o in bpy.data.objects if o.parent is None]:
        r.location.x -= cx
        r.location.y -= cy
        r.location.z -= mn.z

    for mat in bpy.data.materials:
        if mat.use_nodes:
            nt = mat.node_tree
            for n in list(nt.nodes):
                if n.type == "TEX_IMAGE" and n.image and "specularglossiness" in n.image.name.lower():
                    nt.nodes.remove(n)
            bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                if not bsdf.inputs["Roughness"].is_linked:
                    bsdf.inputs["Roughness"].default_value = 0.72 if "body" in mat.name.lower() else 0.85
                if "Specular IOR Level" in bsdf.inputs and not bsdf.inputs["Specular IOR Level"].is_linked:
                    bsdf.inputs["Specular IOR Level"].default_value = 0.25

    for im in list(bpy.data.images):
        nl = im.name.lower()
        if "specularglossiness" in nl:
            bpy.data.images.remove(im, do_unlink=True)
            continue
        target = 1024 if ("body_diffuse" in nl or "basecolor" in nl) else 512
        if im.size[0] > target or im.size[1] > target:
            im.scale(target, target)
            im.pack()

    out = OUT_DIR / "hero_male.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_yup=True,
        export_skins=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_morph=False,
        export_lights=False,
        export_cameras=False,
        export_image_format="WEBP",
        export_image_quality=84,
        export_draco_mesh_compression_enable=False,
    )
    print(f"  Exported Male {out.name}: {out.stat().st_size / 1048576:.2f} MB")


def qa_verify_ol_and_idles():
    """Re-import hero_female.glb (Japanese OL) and hero_male.glb into fresh empty scenes
    and render Front, Back, 3/4 Walk, plus Idle Frame 30 vs Frame 90 to prove living motion!"""
    for glb_name, tag in [("hero_female.glb", "ol"), ("hero_male.glb", "male")]:
        print(f"\n=== [QA RE-IMPORT] Verifying {glb_name} ===")
        clear_scene()
        bpy.ops.import_scene.gltf(filepath=str(OUT_DIR / glb_name))

        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 16
        scene.cycles.use_denoising = True
        scene.render.resolution_x = 560
        scene.render.resolution_y = 800
        scene.render.image_settings.file_format = "PNG"

        world = bpy.data.worlds.new("QAW")
        world.use_nodes = True
        bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
        bg.inputs["Color"].default_value = (0.36, 0.38, 0.43, 1.0)
        bg.inputs["Strength"].default_value = 0.95
        scene.world = world

        for pos, energy in [((1.4, -2.6, 2.3), 150), ((-1.5, 2.4, 2.1), 120)]:
            ld = bpy.data.lights.new("L", "AREA"); ld.energy = energy; ld.size = 1.6
            lo = bpy.data.objects.new("L", ld); lo.location = pos
            lo.rotation_euler = (Vector((0, 0, 1.0)) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
            scene.collection.objects.link(lo)

        cd = bpy.data.cameras.new("C"); cd.lens = 50
        cam = bpy.data.objects.new("C", cd); scene.collection.objects.link(cam); scene.camera = cam

        arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
        idle_act = next(a for a in bpy.data.actions if "idle" in a.name.lower())
        walk_act = next(a for a in bpy.data.actions if "walk" in a.name.lower())

        # Idle Frame 30 (head glancing left, inhaling)
        arm.animation_data.action = idle_act
        scene.frame_set(30)
        mn, mx = world_mesh_bbox()
        mid_z = (mn.z + mx.z) * 0.5
        print(f"  {glb_name} Idle f=30 bbox: min={tuple(round(v,3) for v in mn)} max={tuple(round(v,3) for v in mx)} h={mx.z-mn.z:.3f}m")
        cam.location = Vector((0.15, -3.05, mid_z + 0.08))
        cam.rotation_euler = (Vector((0, 0, mid_z)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(QA_DIR / f"qa_{tag}_idle_f30.png")
        bpy.ops.render.render(write_still=True)

        # Idle Frame 90 (head glancing right, opposite weight shift!)
        scene.frame_set(90)
        scene.render.filepath = str(QA_DIR / f"qa_{tag}_idle_f90.png")
        bpy.ops.render.render(write_still=True)

        if tag == "ol":
            # Back view of Japanese OL
            scene.frame_set(30)
            cam.location = Vector((-0.25, +2.9, mid_z + 0.15))
            cam.rotation_euler = (Vector((0, 0, mid_z)) - cam.location).to_track_quat("-Z", "Y").to_euler()
            scene.render.filepath = str(QA_DIR / "qa_ol_back.png")
            bpy.ops.render.render(write_still=True)

            # 3/4 Mid-stride Walk of Japanese OL (verify skirt, stockings, heels!)
            arm.animation_data.action = walk_act
            scene.frame_set(8)
            cam.location = Vector((1.7, -2.55, mid_z + 0.08))
            cam.rotation_euler = (Vector((0, 0, mid_z)) - cam.location).to_track_quat("-Z", "Y").to_euler()
            scene.render.filepath = str(QA_DIR / "qa_ol_walk.png")
            bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    build_japanese_ol_female()
    build_male_with_lively_idle()
    qa_verify_ol_and_idles()
    print("\nJAPANESE OL + LIVELY IDLES BUILD & QA COMPLETE!")
