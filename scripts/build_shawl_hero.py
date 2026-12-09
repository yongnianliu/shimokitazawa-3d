#!/usr/bin/env python3
"""Build uncompressed, max-precision assets/hero_female.glb directly from raw/plateau_2025/characters/trellis_shawl_raw.glb.

- Preserves FULL 2048x2048 texture (lossless PNG via export_image_format='AUTO')
- Zero mesh decimation, zero Draco compression
- Patches tiny marching-cubes pinholes, welds vertices & enables smooth shading
- Builds anatomically fitted 22-bone Mixamo-standard Armature + Blender Bone Heat skinning
- Bakes 120-frame natural breathing Idle + 46-frame graceful barefoot feminine Walk
- Re-imports final assets/hero_female.glb and renders Cycles Front/Side Idle & Walk QA
"""

import math
import re
from pathlib import Path
import bpy
import bmesh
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


def create_mixamo_armature(mesh_obj):
    """Create a clean 22-bone Mixamo-standard Armature fitted directly to the 1.65m shawl figure."""
    arm_data = bpy.data.armatures.new("Armature")
    arm = bpy.data.objects.new("Armature", arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connect=False):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent is not None:
            b.parent = eb[parent]
            b.use_connect = connect
        return b

    # Spine chain (center X=0, Y=0, Z=0..1.65)
    add_bone("mixamorig:Hips",   (0.0, 0.00, 0.88), (0.0, 0.00, 0.99))
    add_bone("mixamorig:Spine",  (0.0, 0.00, 0.99), (0.0, 0.00, 1.12), "mixamorig:Hips", True)
    add_bone("mixamorig:Spine1", (0.0, 0.00, 1.12), (0.0, 0.00, 1.25), "mixamorig:Spine", True)
    add_bone("mixamorig:Spine2", (0.0, 0.00, 1.25), (0.0, 0.00, 1.38), "mixamorig:Spine1", True)
    add_bone("mixamorig:Neck",   (0.0, 0.00, 1.38), (0.0, 0.00, 1.46), "mixamorig:Spine2", True)
    add_bone("mixamorig:Head",   (0.0, 0.00, 1.46), (0.0, -0.01, 1.65), "mixamorig:Neck", True)

    # Arms fitted to her relaxed standing A-pose (+X = Left, -X = Right)
    for side, sx in (("Left", +1.0), ("Right", -1.0)):
        add_bone(f"mixamorig:{side}Shoulder", (0.04 * sx, 0.01, 1.35), (0.165 * sx, 0.01, 1.34), "mixamorig:Spine2", False)
        add_bone(f"mixamorig:{side}Arm",      (0.165 * sx, 0.01, 1.34), (0.255 * sx, 0.01, 1.07), f"mixamorig:{side}Shoulder", True)
        add_bone(f"mixamorig:{side}ForeArm",  (0.255 * sx, 0.01, 1.07), (0.335 * sx, -0.01, 0.82), f"mixamorig:{side}Arm", True)
        add_bone(f"mixamorig:{side}Hand",     (0.335 * sx, -0.01, 0.82), (0.375 * sx, -0.02, 0.72), f"mixamorig:{side}ForeArm", True)

    # Legs fitted to her straight barefoot stance
    for side, sx in (("Left", +1.0), ("Right", -1.0)):
        add_bone(f"mixamorig:{side}UpLeg",   (0.095 * sx, 0.00, 0.855), (0.092 * sx, -0.01, 0.455), "mixamorig:Hips", False)
        add_bone(f"mixamorig:{side}Leg",     (0.092 * sx, -0.01, 0.455), (0.088 * sx, 0.02, 0.080), f"mixamorig:{side}UpLeg", True)
        add_bone(f"mixamorig:{side}Foot",    (0.088 * sx, 0.02, 0.080), (0.092 * sx, -0.085, 0.022), f"mixamorig:{side}Leg", True)
        add_bone(f"mixamorig:{side}ToeBase", (0.092 * sx, -0.085, 0.022), (0.095 * sx, -0.165, 0.018), f"mixamorig:{side}Foot", True)

    bpy.ops.object.mode_set(mode="OBJECT")

    # Parent mesh to armature with Automatic Bone Heat Weights
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")

    # Verify weight coverage; if any vertex has 0 weight, assign to nearest bone smoothly
    me = mesh_obj.data
    unweighted = [v.index for v in me.vertices if len(v.groups) == 0]
    if unweighted:
        print(f"Fixing {len(unweighted)} unweighted vertices via nearest bone...", flush=True)
        bone_mids = [
            (b.name, (b.head_local + b.tail_local) * 0.5)
            for b in arm.data.bones
        ]
        vg_map = {vg.name: vg for vg in mesh_obj.vertex_groups}
        for vi in unweighted:
            co = me.vertices[vi].co
            best_bn = min(bone_mids, key=lambda bm: (bm[1] - co).length)[0]
            if best_bn not in vg_map:
                vg_map[best_bn] = mesh_obj.vertex_groups.new(name=best_bn)
            vg_map[best_bn].add([vi], 1.0, "REPLACE")

    # Prevent inner shawl panels (|x| < 0.21, z in 0.62..1.30) from being pulled by arm swing
    # and poking through the front of the white slip dress during Walk!
    arm_vg_ids = {
        vg.index for vg in mesh_obj.vertex_groups
        if canon_bone(vg.name) in ("LeftArm", "RightArm", "LeftForeArm", "RightForeArm", "LeftHand", "RightHand")
    }
    spine_vg = mesh_obj.vertex_groups["mixamorig:Spine"]
    spine1_vg = mesh_obj.vertex_groups["mixamorig:Spine1"]
    hips_vg = mesh_obj.vertex_groups["mixamorig:Hips"]
    for v in me.vertices:
        co = v.co
        if 0.60 <= co.z <= 1.32 and abs(co.x) < 0.22:
            # Smooth ramp: 100% torso inside |x| < 0.16, blending to arm by |x| = 0.22
            t_keep = max(0.0, min(1.0, (abs(co.x) - 0.16) / 0.06))
            removed = 0.0
            for g in list(v.groups):
                if g.group in arm_vg_ids and g.weight > 0.0:
                    new_w = g.weight * t_keep
                    removed += (g.weight - new_w)
                    mesh_obj.vertex_groups[g.group].add([v.index], new_w, "REPLACE")
            if removed > 1e-4:
                tgt_vg = spine1_vg if co.z > 1.05 else (spine_vg if co.z > 0.86 else hips_vg)
                tgt_vg.add([v.index], removed, "ADD")

    # Smooth weights slightly so shawl & slip dress deform cleanly without creases
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.35, repeat=2)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    print(f"Rigged mesh with {len(arm.data.bones)} bones, {len(mesh_obj.vertex_groups)} vertex groups")
    return arm


def build_idle_action(arm, base_hips_loc: Vector):
    """Build 120-frame natural breathing Idle directly around her relaxed A-pose rest posture."""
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

    # Her rest pose is ALREADY relaxed standing A-pose, so only tiny natural posture adjustments!
    base_tweaks = {
        "LeftArm":     Euler((math.radians(+2.0), math.radians(+4.0), 0.0), "XYZ").to_matrix(),
        "RightArm":    Euler((math.radians(+2.0), math.radians(-4.0), 0.0), "XYZ").to_matrix(),
        "LeftForeArm": Euler((math.radians(-4.0), math.radians(+4.0), 0.0), "XYZ").to_matrix(),
        "RightForeArm":Euler((math.radians(-4.0), math.radians(-4.0), 0.0), "XYZ").to_matrix(),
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
            "LeftShoulder":  Euler((0.0, math.radians(-1.0 * breath), 0.0), "XYZ"),
            "RightShoulder": Euler((0.0, math.radians(+1.0 * breath), 0.0), "XYZ"),
            "LeftArm":       Euler((math.radians(1.5 * sway), math.radians(-0.8 * breath), 0.0), "XYZ"),
            "RightArm":      Euler((math.radians(-1.5 * sway), math.radians(+0.8 * breath), 0.0), "XYZ"),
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
    """Retarget 46-frame graceful feminine Walk from female_walk_ref.blend onto our A-pose Mixamo rig."""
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
    leg_swing_damp = 0.58
    for f in range(1, n_frames + 1):
        bpy.context.scene.frame_set(f)
        bpy.context.view_layer.update()
        phase = 2.0 * math.pi * ((f - 1) / float(n_frames - 1))
        dz = ((src_arm.matrix_world @ src_hips.head).z - src_hips_z0) * 0.38
        tgt_hips.location = base_hips_loc + up_in_hips * dz
        tgt_hips.keyframe_insert(data_path="location", frame=f)

        for bn in ordered_bones:
            cb = canon_bone(bn)
            if cb not in src_by_canon:
                continue
            tgt_pb = tgt_arm.pose.bones[bn]

            if cb in ARM_BONES:
                # Rest pose is ALREADY natural hanging A-pose, so apply pure gentle swing around it!
                swing = math.sin(phase)
                if cb == "LeftArm":
                    delta_w = Euler((math.radians(12.0 * swing), math.radians(+3.0), 0.0), "XYZ").to_matrix()
                elif cb == "RightArm":
                    delta_w = Euler((math.radians(-12.0 * swing), math.radians(-3.0), 0.0), "XYZ").to_matrix()
                elif cb == "LeftForeArm":
                    bend = 12.0 * swing - 6.0 - 6.0 * max(0.0, -swing)
                    delta_w = Euler((math.radians(bend), math.radians(+3.0), 0.0), "XYZ").to_matrix()
                elif cb == "RightForeArm":
                    bend = -12.0 * swing - 6.0 - 6.0 * max(0.0, swing)
                    delta_w = Euler((math.radians(bend), math.radians(-3.0), 0.0), "XYZ").to_matrix()
                elif cb == "LeftHand":
                    bend = 12.0 * swing - 5.0 - 6.0 * max(0.0, -swing)
                    delta_w = Euler((math.radians(bend), math.radians(+3.0), 0.0), "XYZ").to_matrix()
                elif cb == "RightHand":
                    bend = -12.0 * swing - 5.0 - 6.0 * max(0.0, swing)
                    delta_w = Euler((math.radians(bend), math.radians(-3.0), 0.0), "XYZ").to_matrix()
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

    for o in loaded:
        if o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    return walk_act


def render_qa():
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

    center = Vector((0.0, 0.0, 0.83))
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

    render_shot("Idle", 30, (0.0, -2.9, 0.90), "v21_shawl_idle_front.png")
    render_shot("Idle", 30, (2.7, -0.3, 0.90), "v21_shawl_idle_side.png")
    render_shot("Walk", 12, (0.0, -2.9, 0.90), "v21_shawl_walk_front_f12.png")
    render_shot("Walk", 24, (2.7, -0.3, 0.90), "v21_shawl_walk_side_f24.png")


def main():
    clear_scene()
    src_glb = CHAR_DIR / "trellis_shawl_raw.glb"
    bpy.ops.import_scene.gltf(filepath=str(src_glb))

    mesh_obj = next(o for o in bpy.data.objects if o.type == "MESH")
    mesh_obj.name = "HeroFemale_Body"

    # Unparent from any glTF root empty and apply transforms cleanly
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Remove leftover empties
    for o in list(bpy.data.objects):
        if o.type == "EMPTY":
            bpy.data.objects.remove(o, do_unlink=True)

    # Scale to 1.65 m tall & ground at Z = 0.0, centered at X=0, Y=0
    mn, mx = get_mesh_world_bbox(mesh_obj)
    cur_h = mx.z - mn.z
    s = 1.65 / max(cur_h, 1e-4)
    mesh_obj.scale = (s, s, s)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mn, mx = get_mesh_world_bbox(mesh_obj)
    mesh_obj.location = (-(mn.x + mx.x) * 0.5, -(mn.y + mx.y) * 0.5, -mn.z)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    mn2, mx2 = get_mesh_world_bbox(mesh_obj)
    print(f"Scaled & grounded BBox: min={mn2} max={mx2} height={mx2.z - mn2.z:.3f}m")

    # Weld vertices, fill tiny pinholes, smooth shading (ZERO decimation!)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bm = bmesh.from_edit_mesh(mesh_obj.data)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=12)
    bmesh.update_edit_mesh(mesh_obj.data)
    bpy.ops.object.mode_set(mode="OBJECT")
    mesh_obj.data.polygons.foreach_set("use_smooth", [True] * len(mesh_obj.data.polygons))
    mesh_obj.data.update()
    print(f"Welded & smoothed mesh: {len(mesh_obj.data.vertices)} verts, {len(mesh_obj.data.polygons)} polys")

    # Preserve FULL 2048x2048 original texture & natural PBR material
    img = next(i for i in bpy.data.images if i.size[0] >= 512)
    print(f"Preserving FULL resolution texture: {img.name} {img.size[0]}x{img.size[1]}")
    img.pack()

    mat = bpy.data.materials.new("HeroFemale_Original")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.66
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.28

    mesh_obj.data.materials.clear()
    mesh_obj.data.materials.append(mat)

    # Create fitted 22-bone Mixamo Armature + Automatic Bone Heat Weights
    arm = create_mixamo_armature(mesh_obj)

    # Build Idle & Walk animations
    base_hips_loc = Vector((0.0, 0.0, 0.0))
    idle_act = build_idle_action(arm, base_hips_loc)
    walk_act = build_walk_action(arm, CHAR_DIR / "female_walk_ref.blend", base_hips_loc)

    arm.animation_data.action = None
    for act in (idle_act, walk_act):
        tr = arm.animation_data.nla_tracks.new()
        tr.name = act.name
        st = tr.strips.new(act.name, int(act.frame_range[0]), act)
        st.name = act.name

    # Export UNCOMPRESSED (AUTO lossless PNG texture, NO Draco, NO decimation!)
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
        export_image_format="AUTO",
        export_draco_mesh_compression_enable=False,
    )
    print(f"EXPORTED {OUT_GLB} ({OUT_GLB.stat().st_size:,} bytes)")

    render_qa()


if __name__ == "__main__":
    main()
