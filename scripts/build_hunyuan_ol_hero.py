#!/usr/bin/env python3
"""Build assets/hero_female.glb from the Hunyuan3D-2.1 PBR mesh auto-rigged by Make-It-Animatable-v2.

Pipeline:
1. Import raw/plateau_2025/characters/mia_hunyuan_ol_raw.glb (24k verts, 40k polys,
   22-bone Mixamo skeleton in canonical T-pose with neural LBS skinning weights).
2. Remove helper Icosphere, clear bundled Standard Run action.
3. Scale cleanly to 1.66 m tall and ground feet at Z = 0.0.
4. Resize 2K Hunyuan albedo texture to 1024x1024 (saves 12 MB VRAM on iOS) and split
   polygons into 5 semantic material slots (OL_HeadSkinHair, OL_WhiteShirt,
   OL_BlackSkirt, OL_Stockings, OL_PatentHeels) using Z-height + vertex UV albedo so
   the Fitting Room color switcher works seamlessly on the Hunyuan3D heroine.
5. Build two natural feminine animations:
   - Idle (120 frames @ 30fps): relaxed hanging arms from T-pose, straight close legs,
     gentle breathing, subtle weight shift & soft head glance.
   - Walk (46 frames @ 30fps): retargeted from female_walk_ref.blend (upright feminine
     catwalk stride + relaxed hanging feminine arm swing).
6. Export WITHOUT Draco (100% skin-safe) to assets/hero_female.glb.
7. Re-import assets/hero_female.glb into a fresh empty scene and render Cycles QA
   (Idle front/side + Walk front/side at stride peak).
"""

import math
import re
from pathlib import Path
import bpy
from mathutils import Vector, Matrix, Euler

REPO = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
CHAR_DIR = REPO / "raw/plateau_2025/characters"
OUT_GLB = REPO / "assets/hero_female.glb"
QA_DIR = Path("/tmp")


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


def get_mesh_world_bbox(mesh_obj):
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    eo = mesh_obj.evaluated_get(deps)
    me = eo.to_mesh()
    mw = eo.matrix_world
    pts = [mw @ v.co for v in me.vertices]
    eo.to_mesh_clear()
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def make_slot_material(name: str, img, roughness=0.68, metallic=0.0, specular=0.32):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular
    return mat


def split_semantic_materials(mesh_obj, img):
    """Assign each polygon to one of 5 semantic material slots using world Z & UV color."""
    w, h = img.size[0], img.size[1]
    px = list(img.pixels)  # flat RGBA floats

    def sample_rgb(u, v):
        ix = min(w - 1, max(0, int((u % 1.0) * w)))
        iy = min(h - 1, max(0, int((v % 1.0) * h)))
        idx = (iy * w + ix) * 4
        return px[idx], px[idx + 1], px[idx + 2]

    # Create 5 semantic materials sharing the single 1K Hunyuan albedo image
    m_body = make_slot_material("OL_HeadSkinHair", img, roughness=0.74, metallic=0.0, specular=0.25)
    m_shirt = make_slot_material("OL_WhiteShirt", img, roughness=0.72, metallic=0.0, specular=0.24)
    m_skirt = make_slot_material("OL_BlackSkirt", img, roughness=0.68, metallic=0.0, specular=0.26)
    m_hose = make_slot_material("OL_Stockings", img, roughness=0.52, metallic=0.0, specular=0.30)
    m_heels = make_slot_material("OL_PatentHeels", img, roughness=0.18, metallic=0.08, specular=0.75)

    me = mesh_obj.data
    me.materials.clear()
    for m in (m_body, m_shirt, m_skirt, m_hose, m_heels):
        me.materials.append(m)

    uv_layer = me.uv_layers.active.data if me.uv_layers.active else None
    mw = mesh_obj.matrix_world

    # Compute Z bounds in world space
    zs = [(mw @ v.co).z for v in me.vertices]
    z_min, z_max = min(zs), max(zs)
    z_span = max(z_max - z_min, 1e-4)

    # Identify vertex groups for Hands so wrists/hands stay OL_HeadSkinHair
    hand_vgs = {
        vg.index for vg in mesh_obj.vertex_groups
        if canon_bone(vg.name) in ("LeftHand", "RightHand")
    }
    head_vgs = {
        vg.index for vg in mesh_obj.vertex_groups
        if canon_bone(vg.name) in ("Head", "Neck")
    }

    vert_is_hand = [False] * len(me.vertices)
    vert_is_head = [False] * len(me.vertices)
    for v in me.vertices:
        hw = sum(g.weight for g in v.groups if g.group in hand_vgs)
        hdw = sum(g.weight for g in v.groups if g.group in head_vgs)
        if hw > 0.35:
            vert_is_hand[v.index] = True
        if hdw > 0.45:
            vert_is_head[v.index] = True

    counts = [0, 0, 0, 0, 0]
    for poly in me.polygons:
        c = mw @ poly.center
        zn = (c.z - z_min) / z_span

        # Sample polygon center UV color
        if uv_layer is not None:
            u = sum(uv_layer[li].uv.x for li in poly.loop_indices) / len(poly.loop_indices)
            v = sum(uv_layer[li].uv.y for li in poly.loop_indices) / len(poly.loop_indices)
            r, g, b = sample_rgb(u, v)
        else:
            r = g = b = 0.5
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        # Warm skin detector (red noticeably higher than blue)
        is_skin = (r - b > 0.08) and (lum > 0.32)

        is_hand = any(vert_is_hand[vi] for vi in poly.vertices)
        is_head = any(vert_is_head[vi] for vi in poly.vertices)

        # Classify cleanly:
        # 0 = OL_HeadSkinHair, 1 = OL_WhiteShirt, 2 = OL_BlackSkirt, 3 = OL_Stockings, 4 = OL_PatentHeels
        if is_head or zn > 0.835:
            slot = 0
        elif is_hand:
            slot = 0
        elif zn < 0.075:
            # High-heel pumps: dark shoe leather vs sheer stocking instep
            if lum < 0.18 or zn < 0.042:
                slot = 4  # OL_PatentHeels
            else:
                slot = 3  # OL_Stockings
        elif zn < 0.445:
            # Legs in sheer black stockings (keep very top dark skirt hem out)
            if zn > 0.415 and lum < 0.12:
                slot = 2  # OL_BlackSkirt
            else:
                slot = 3  # OL_Stockings
        elif zn < 0.635:
            # High-waisted black mini skirt vs white shirt waist line
            if lum > 0.45 and zn > 0.575:
                slot = 1  # OL_WhiteShirt
            elif lum < 0.25 and abs(c.x) < 0.24:
                slot = 2  # OL_BlackSkirt
            elif lum > 0.50:
                slot = 1  # White sleeve hanging alongside skirt
            else:
                slot = 2
        else:
            # Upper torso & sleeves (0.635 .. 0.835): white shirt vs V-neck skin
            if is_skin and abs(c.x) < 0.12 and zn > 0.72:
                slot = 0  # Neck / V-neck skin
            elif lum > 0.42:
                slot = 1  # OL_WhiteShirt
            else:
                slot = 0

        poly.material_index = slot
        counts[slot] += 1

    print("Material slot poly counts [Body, Shirt, Skirt, Stockings, Heels]:", counts)


def build_idle_action(arm, base_hips_loc: Vector):
    """Build 120-frame lively, relaxed standing Idle from canonical T-pose."""
    tgt_world_rot = arm.matrix_world.to_3x3().normalized()
    tgt_world_rot_inv = tgt_world_rot.inverted()
    tgt_rest_w = {
        b.name: (tgt_world_rot @ b.matrix_local.to_3x3().normalized())
        for b in arm.data.bones
    }

    ordered_bones = []
    def visit(b):
        ordered_bones.append(b.name)
        for ch in b.children:
            visit(ch)
    for b in arm.data.bones:
        if b.parent is None:
            visit(b)

    idle_act = bpy.data.actions.new(name="Idle")
    if not arm.animation_data:
        arm.animation_data_create()
    arm.animation_data.action = idle_act

    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)

    # World-space base posture deltas from horizontal T-pose:
    # Blender world: +X = character's LEFT, -X = character's RIGHT, -Y = FRONT, +Z = UP.
    # Dropping LeftArm (+X -> -Z) is a POSITIVE rotation around Y (+68 deg)!
    # Dropping RightArm (-X -> -Z) is a NEGATIVE rotation around Y (-68 deg)!
    base_tweaks = {
        "LeftShoulder":  Euler((0.0, math.radians(+6.0), 0.0), "XYZ").to_matrix(),
        "RightShoulder": Euler((0.0, math.radians(-6.0), 0.0), "XYZ").to_matrix(),
        "LeftArm":       Euler((math.radians(+3.0), math.radians(+70.0), 0.0), "XYZ").to_matrix(),
        "RightArm":      Euler((math.radians(+3.0), math.radians(-70.0), 0.0), "XYZ").to_matrix(),
        "LeftForeArm":   Euler((math.radians(-8.0), math.radians(+74.0), 0.0), "XYZ").to_matrix(),
        "RightForeArm":  Euler((math.radians(-8.0), math.radians(-74.0), 0.0), "XYZ").to_matrix(),
        "LeftHand":      Euler((math.radians(-6.0), math.radians(+76.0), 0.0), "XYZ").to_matrix(),
        "RightHand":     Euler((math.radians(-6.0), math.radians(-76.0), 0.0), "XYZ").to_matrix(),
        "LeftUpLeg":     Euler((0.0, math.radians(-2.0), math.radians(-1.5)), "XYZ").to_matrix(),
        "RightUpLeg":    Euler((0.0, math.radians(+2.0), math.radians(+1.5)), "XYZ").to_matrix(),
        "LeftFoot":      Euler((0.0, math.radians(+2.0), 0.0), "XYZ").to_matrix(),
        "RightFoot":     Euler((0.0, math.radians(-2.0), 0.0), "XYZ").to_matrix(),
    }

    hips_pb = next(pb for pb in arm.pose.bones if canon_bone(pb.name) == "Hips")
    arm_scale = arm.matrix_world.to_scale().z
    bone_rest_3x3 = hips_pb.bone.matrix_local.to_3x3().normalized()
    up_in_hips = (bone_rest_3x3.inverted() @ (tgt_world_rot_inv @ Vector((0.0, 0.0, 1.0)))) / max(arm_scale, 1e-5)
    side_in_hips = (bone_rest_3x3.inverted() @ (tgt_world_rot_inv @ Vector((1.0, 0.0, 0.0)))) / max(arm_scale, 1e-5)

    n_frames = 120
    for f in range(1, n_frames + 1):
        t = (f - 1) / float(n_frames)
        w1 = 2.0 * math.pi * t
        w2 = 4.0 * math.pi * t
        breath = math.sin(w2)
        sway = math.sin(w1)

        hips_pb.location = base_hips_loc + up_in_hips * (0.0025 * breath) + side_in_hips * (0.004 * sway)
        hips_pb.keyframe_insert(data_path="location", frame=f)

        dyn = {
            "Hips":          Euler((0.0, math.radians(0.8 * sway), math.radians(1.0 * sway)), "XYZ"),
            "Spine":         Euler((math.radians(0.8 * breath), math.radians(-0.5 * sway), 0.0), "XYZ"),
            "Spine1":        Euler((math.radians(1.2 * breath), 0.0, 0.0), "XYZ"),
            "Spine2":        Euler((math.radians(1.0 * breath), 0.0, math.radians(-0.8 * sway)), "XYZ"),
            "Neck":          Euler((math.radians(-0.6 * breath), 0.0, math.radians(1.8 * math.sin(w1 + 0.6))), "XYZ"),
            "Head":          Euler((math.radians(1.2 * math.sin(w1 + 1.0)), math.radians(1.0 * sway), math.radians(3.5 * math.sin(w1 + 0.6))), "XYZ"),
            "LeftShoulder":  Euler((0.0, math.radians(-1.2 * breath), 0.0), "XYZ"),
            "RightShoulder": Euler((0.0, math.radians(+1.2 * breath), 0.0), "XYZ"),
            "LeftArm":       Euler((math.radians(1.4 * sway), math.radians(-1.0 * breath), 0.0), "XYZ"),
            "RightArm":      Euler((math.radians(-1.4 * sway), math.radians(+1.0 * breath), 0.0), "XYZ"),
        }

        for bn in ordered_bones:
            cb = canon_bone(bn)
            tgt_pb = arm.pose.bones[bn]
            delta_w = base_tweaks.get(cb, Matrix.Identity(3))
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


def build_walk_action(tgt_arm, src_blend_path: Path, base_hips_loc: Vector):
    """Retarget 46-frame feminine catwalk from female_walk_ref.blend onto our T-pose Mixamo rig."""
    ARM_BONES = {
        "LeftShoulder", "RightShoulder",
        "LeftArm", "RightArm",
        "LeftForeArm", "RightForeArm",
        "LeftHand", "RightHand",
    }

    with bpy.data.libraries.load(str(src_blend_path), link=False) as (df, dt):
        dt.objects = [
            n for n in df.objects
            if n in ("Sketchfab_model", "RootNode", "Object_2", "Object_4", "Object_7", "Girl Dancer Skeleton")
            or n.endswith(".fbx")
        ]
    loaded = [o for o in dt.objects if o is not None]
    for o in loaded:
        bpy.context.scene.collection.objects.link(o)
    src_arm = next(o for o in loaded if o.type == "ARMATURE")
    bpy.context.view_layer.update()

    src_world_rot = src_arm.matrix_world.to_3x3().normalized()
    tgt_world_rot = tgt_arm.matrix_world.to_3x3().normalized()
    tgt_world_rot_inv = tgt_world_rot.inverted()

    # Stand source rest skeleton upright (+90 deg X)
    pitch_fix = Euler((math.radians(90.0), 0.0, 0.0), "XYZ").to_matrix()
    src_by_canon = {}
    src_rest_w = {}
    for b in src_arm.data.bones:
        cb = canon_bone(b.name)
        src_by_canon[cb] = b.name
        src_rest_w[cb] = pitch_fix @ (src_world_rot @ b.matrix_local.to_3x3().normalized())

    tgt_rest_w = {
        b.name: (tgt_world_rot @ b.matrix_local.to_3x3().normalized())
        for b in tgt_arm.data.bones
    }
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

    n_frames = 46
    leg_swing_damp = 0.65
    for f in range(1, n_frames + 1):
        bpy.context.scene.frame_set(f)
        bpy.context.view_layer.update()
        phase = 2.0 * math.pi * ((f - 1) / float(n_frames - 1))
        dz = ((src_arm.matrix_world @ src_hips.head).z - src_hips_z0) * 0.42
        tgt_hips.location = base_hips_loc + up_in_hips * dz
        tgt_hips.keyframe_insert(data_path="location", frame=f)

        for bn in ordered_bones:
            cb = canon_bone(bn)
            if cb not in src_by_canon:
                continue
            tgt_pb = tgt_arm.pose.bones[bn]

            if cb in ARM_BONES:
                # Graceful relaxed hanging arm swing from horizontal T-pose (+70 / -70 deg Y drop)
                swing = math.sin(phase)
                if cb == "LeftShoulder":
                    delta_w = Euler((0.0, math.radians(+6.0), 0.0), "XYZ").to_matrix()
                elif cb == "RightShoulder":
                    delta_w = Euler((0.0, math.radians(-6.0), 0.0), "XYZ").to_matrix()
                elif cb == "LeftArm":
                    delta_w = Euler((math.radians(15.0 * swing), math.radians(+69.0), 0.0), "XYZ").to_matrix()
                elif cb == "RightArm":
                    delta_w = Euler((math.radians(-15.0 * swing), math.radians(-69.0), 0.0), "XYZ").to_matrix()
                elif cb == "LeftForeArm":
                    bend = 15.0 * swing - 10.0 - 10.0 * max(0.0, -swing)
                    delta_w = Euler((math.radians(bend), math.radians(+73.0), 0.0), "XYZ").to_matrix()
                elif cb == "RightForeArm":
                    bend = -15.0 * swing - 10.0 - 10.0 * max(0.0, swing)
                    delta_w = Euler((math.radians(bend), math.radians(-73.0), 0.0), "XYZ").to_matrix()
                elif cb == "LeftHand":
                    bend = 15.0 * swing - 8.0 - 10.0 * max(0.0, -swing)
                    delta_w = Euler((math.radians(bend), math.radians(+75.0), 0.0), "XYZ").to_matrix()
                elif cb == "RightHand":
                    bend = -15.0 * swing - 8.0 - 10.0 * max(0.0, swing)
                    delta_w = Euler((math.radians(bend), math.radians(-75.0), 0.0), "XYZ").to_matrix()
                else:
                    delta_w = Matrix.Identity(3)
            else:
                src_pb = src_arm.pose.bones[src_by_canon[cb]]
                src_pose_w = src_world_rot @ src_pb.matrix.to_3x3().normalized()
                delta_w = src_pose_w @ src_rest_w[cb].inverted()
                if cb in ("LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot"):
                    q = delta_w.to_quaternion()
                    q_id = Matrix.Identity(3).to_quaternion()
                    delta_w = q_id.slerp(q, leg_swing_damp).to_matrix()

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

    # Remove imported source walk rig
    for o in loaded:
        if o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    return walk_act


def render_qa():
    """Re-import final assets/hero_female.glb and render Idle & Walk QA views."""
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(OUT_GLB))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    print("Re-imported GLB:", [(o.name, len(o.data.vertices), len(o.data.polygons)) for o in meshes])
    print("Re-imported Actions:", [a.name for a in bpy.data.actions])
    print("Re-imported NLA tracks:", [t.name for t in arm.animation_data.nla_tracks])
    print("Re-imported Images:", [(i.name, i.size[0], i.size[1]) for i in bpy.data.images])

    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 24
    sc.render.resolution_x = 640
    sc.render.resolution_y = 960
    sc.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("W")
    sc.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.35, 0.35, 0.38, 1.0)
    bg.inputs[1].default_value = 0.85

    center = Vector((0.0, 0.0, 0.84))
    def add_light(name, loc, energy):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.size = 2.0
        lo = bpy.data.objects.new(name, ld)
        sc.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (center - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    add_light("Key", (1.6, -2.8, 2.2), 200)
    add_light("Fill", (-2.0, -2.0, 1.3), 90)
    add_light("Rim", (0.0, 2.6, 2.0), 130)

    cam_d = bpy.data.cameras.new("Cam")
    cam_d.lens = 55
    cam = bpy.data.objects.new("Cam", cam_d)
    sc.collection.objects.link(cam)
    sc.camera = cam

    def render_shot(track_name, frame, cam_loc, out_name):
        arm.animation_data.action = None
        for t in arm.animation_data.nla_tracks:
            t.mute = (t.name != track_name)
        sc.frame_set(frame)
        bpy.context.view_layer.update()
        cam.location = cam_loc
        cam.rotation_euler = (center - Vector(cam_loc)).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = str(QA_DIR / out_name)
        bpy.ops.render.render(write_still=True)

    render_shot("Idle", 30, (0.0, -2.9, 0.90), "v20_hunyuan_idle_front.png")
    render_shot("Idle", 30, (2.7, -0.3, 0.90), "v20_hunyuan_idle_side.png")
    render_shot("Walk", 12, (0.0, -2.9, 0.90), "v20_hunyuan_walk_front_f12.png")
    render_shot("Walk", 24, (2.7, -0.3, 0.90), "v20_hunyuan_walk_side_f24.png")


def main():
    clear_scene()
    src_glb = CHAR_DIR / "mia_hunyuan_ol_raw.glb"
    bpy.ops.import_scene.gltf(filepath=str(src_glb))

    # Remove Icosphere helper
    for o in list(bpy.data.objects):
        if o.type == "MESH" and ("Icosphere" in o.name or len(o.data.vertices) < 100):
            bpy.data.objects.remove(o, do_unlink=True)

    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    mesh_obj = next(o for o in bpy.data.objects if o.type == "MESH")
    mesh_obj.name = "OL_HunyuanBody"

    # Clear imported Run action & reset pose to canonical T-pose
    if arm.animation_data:
        arm.animation_data.action = None
        for t in list(arm.animation_data.nla_tracks):
            arm.animation_data.nla_tracks.remove(t)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a, do_unlink=True)
    for pb in arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()

    # Scale to 1.66 m tall & ground at Z = 0.0
    mn, mx = get_mesh_world_bbox(mesh_obj)
    cur_h = mx.z - mn.z
    target_h = 1.66
    s = target_h / max(cur_h, 1e-4)
    arm.scale = (arm.scale.x * s, arm.scale.y * s, arm.scale.z * s)
    bpy.context.view_layer.update()
    mn, mx = get_mesh_world_bbox(mesh_obj)
    cx = (mn.x + mx.x) * 0.5
    cy = (mn.y + mx.y) * 0.5
    arm.location.x -= cx
    arm.location.y -= cy
    arm.location.z -= mn.z
    bpy.context.view_layer.update()
    mn2, mx2 = get_mesh_world_bbox(mesh_obj)
    print(f"Scaled & grounded BBox: min={mn2} max={mx2} height={mx2.z - mn2.z:.3f}m")

    # Weld split triangle vertices (120k -> ~24k) and enable smooth shading so close-ups
    # have zero faceted triangles and GLB shrinks ~2.5x!
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.object.mode_set(mode="OBJECT")
    mesh_obj.data.polygons.foreach_set("use_smooth", [True] * len(mesh_obj.data.polygons))
    mesh_obj.data.update()
    print(f"Welded & smoothed mesh: {len(mesh_obj.data.vertices)} verts, {len(mesh_obj.data.polygons)} polys")

    # Resize 2048x2048 albedo image to 1024x1024 for iOS VRAM budget & split semantic material slots
    img = next(i for i in bpy.data.images if i.size[0] >= 512)
    if img.size[0] > 1024:
        img.scale(1024, 1024)
    img.pack()
    split_semantic_materials(mesh_obj, img)

    # Build Idle & Walk animations
    base_hips_loc = Vector((0.0, 0.0, 0.0))
    idle_act = build_idle_action(arm, base_hips_loc)
    walk_act = build_walk_action(arm, CHAR_DIR / "female_walk_ref.blend", base_hips_loc)

    # Push both actions onto NLA tracks for clean glTF multi-clip export
    arm.animation_data.action = None
    for act in (idle_act, walk_act):
        tr = arm.animation_data.nla_tracks.new()
        tr.name = act.name
        st = tr.strips.new(act.name, int(act.frame_range[0]), act)
        st.name = act.name

    # Export WITHOUT Draco (skin-safe!)
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm

    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_animations=True,
        export_nla_strips=True,
        export_animation_mode="NLA_TRACKS",
        export_image_format="WEBP",
        export_image_quality=88,
        export_draco_mesh_compression_enable=False,
    )
    print(f"EXPORTED {OUT_GLB} ({OUT_GLB.stat().st_size:,} bytes)")

    render_qa()


if __name__ == "__main__":
    main()
