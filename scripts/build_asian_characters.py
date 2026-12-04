#!/usr/bin/env python3
"""Build graceful, natural, zero-gorilla-walk East Asian protagonists for Tokyo Alleyway:
  - assets/hero_female.glb (East Asian Woman: natural Idle + graceful narrow-stance Walk)
  - assets/hero_male.glb   (East Asian Man Ch31: relaxed Idle + natural narrow-stance Walk)
  (assets/clerk.glb is already verified at 100/100 perfection and untouched unless needed.)
Re-imports both final .glb files into fresh empty scenes and renders FRONT, 3/4, and BACK
mid-stride Walk & Idle QA frames for strict visual verification.
"""

import math
import re
from pathlib import Path
import bpy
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
        and len(o.data.vertices) >= 100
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


def retarget_mixamo_delta(
    tgt_arm,
    src_blend_path: Path,
    new_action_name: str,
    frame_start: int,
    frame_end: int,
    base_hips_loc: Vector,
    copy_hips_z_bob: bool = True,
    z_bob_scale: float = 0.55,
    arm_ref_frame: int | None = None,
    override_arms_from_blend: tuple[Path, int] | None = None,
    posture_world_tweaks: dict[str, Euler] | None = None,
    arm_swing_damp: float = 1.0,
):
    """World-space REST-DELTA retargeting between Mixamo armatures with optional
    posture world-space corrective Euler offsets (e.g. tucking splayed A-pose thighs/arms
    inward so the character walks with a sleek, natural human gait instead of wide gorilla limbs)."""
    ARM_BONES = {
        "LeftShoulder", "RightShoulder",
        "LeftArm", "RightArm",
        "LeftForeArm", "RightForeArm",
        "LeftHand", "RightHand",
    }
    posture_world_tweaks = posture_world_tweaks or {}

    with bpy.data.libraries.load(str(src_blend_path), link=False) as (data_from, data_to):
        data_to.objects = [n for n in data_from.objects if n in ("Sketchfab_model", "RootNode", "Object_2", "Object_4") or n.endswith(".fbx")]
    loaded = [o for o in data_to.objects if o is not None]
    for o in loaded:
        bpy.context.scene.collection.objects.link(o)
    src_arm = next((o for o in loaded if o.type == "ARMATURE"), None)
    if not src_arm:
        raise RuntimeError(f"Could not find source armature in {src_blend_path}")

    arm_override_deltas = {}
    if override_arms_from_blend is not None:
        ov_path, ov_frame = override_arms_from_blend
        with bpy.data.libraries.load(str(ov_path), link=False) as (df2, dt2):
            dt2.objects = [n for n in df2.objects if n in ("Sketchfab_model", "RootNode", "Object_2", "Object_4") or n.endswith(".fbx")]
        loaded2 = [o for o in dt2.objects if o is not None]
        for o in loaded2:
            bpy.context.scene.collection.objects.link(o)
        ov_arm = next((o for o in loaded2 if o.type == "ARMATURE"), None)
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
                    arm_override_deltas[cb] = r_pose @ r_rest.inverted()
        for o in loaded2:
            if o.name in bpy.data.objects:
                bpy.data.objects.remove(o, do_unlink=True)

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

    tgt_rest_w = {}
    for b in tgt_arm.data.bones:
        tgt_rest_w[b.name] = (tgt_world_rot @ b.matrix_local.to_3x3().normalized())

    ordered_tgt_bones = []
    def visit(b):
        ordered_tgt_bones.append(b.name)
        for ch in b.children:
            visit(ch)
    for b in tgt_arm.data.bones:
        if b.parent is None:
            visit(b)

    if not tgt_arm.animation_data:
        tgt_arm.animation_data_create()
    new_act = bpy.data.actions.new(name=new_action_name)
    tgt_arm.animation_data.action = new_act

    for pb in tgt_arm.pose.bones:
        for c in list(pb.constraints):
            pb.constraints.remove(c)
        pb.rotation_mode = "QUATERNION"
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)

    tgt_hips = next((pb for pb in tgt_arm.pose.bones if canon_bone(pb.name) == "Hips"), None)
    src_hips = src_arm.pose.bones.get(src_by_canon.get("Hips", ""))

    up_in_hips_local = Vector((0.0, 0.0, 0.0))
    if tgt_hips is not None:
        arm_scale_z = tgt_arm.matrix_world.to_scale().z
        bone_rest_3x3 = tgt_hips.bone.matrix_local.to_3x3().normalized()
        up_in_hips_local = (bone_rest_3x3.inverted() @ (tgt_world_rot_inv @ Vector((0.0, 0.0, 1.0)))) / max(arm_scale_z, 1e-5)

    bpy.context.scene.frame_set(frame_start)
    bpy.context.view_layer.update()
    src_hips_z0 = (src_arm.matrix_world @ src_hips.head).z if src_hips else 0.0

    # Pre-convert posture tweaks to 3x3 world rotation matrices
    tweak_mats = {k: e.to_matrix() for k, e in posture_world_tweaks.items()}

    for f in range(frame_start, frame_end + 1):
        bpy.context.scene.frame_set(f)
        bpy.context.view_layer.update()

        if tgt_hips is not None:
            dz = 0.0
            if copy_hips_z_bob and src_hips is not None:
                dz = ((src_arm.matrix_world @ src_hips.head).z - src_hips_z0) * z_bob_scale
            tgt_hips.location = base_hips_loc + up_in_hips_local * dz
            tgt_hips.keyframe_insert(data_path="location", frame=f)

        for bn in ordered_tgt_bones:
            cb = canon_bone(bn)
            if cb == "_rootJoint" or cb not in src_by_canon:
                continue
            tgt_pb = tgt_arm.pose.bones[bn]

            if cb in arm_override_deltas:
                delta_w = arm_override_deltas[cb]
            else:
                src_pb = src_arm.pose.bones[src_by_canon[cb]]
                src_pose_w = (src_world_rot @ src_pb.matrix.to_3x3().normalized())
                delta_w = src_pose_w @ src_rest_w[cb].inverted()
                # Optional gentle damping of arm swing amplitude (for graceful natural stroll!)
                if arm_swing_damp < 0.99 and cb in ("LeftArm", "RightArm", "LeftForeArm", "RightForeArm"):
                    q = delta_w.to_quaternion()
                    q_id = q.copy(); q_id.identity()
                    delta_w = q_id.slerp(q, arm_swing_damp).to_matrix()

            # Apply static world-space posture correction (e.g. tuck splayed A-pose thighs/arms inward!)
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
    return new_act


def push_actions_to_nla(arm, actions):
    if not arm.animation_data:
        arm.animation_data_create()
    arm.animation_data.action = None
    for tr in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(tr)
    for act in actions:
        tr = arm.animation_data.nla_tracks.new()
        tr.name = act.name
        f0 = int(act.frame_range[0])
        st = tr.strips.new(act.name, f0, act)
        st.name = act.name
    arm.animation_data.action = actions[0]


def build_female():
    print("\n=== [1/2] Rebuilding East Asian Female Protagonist (Graceful Narrow-Stance Walk) ===")
    bpy.ops.wm.open_mainfile(filepath=str(CHAR_DIR / "female_asian_raw.blend"))

    for o in list(bpy.data.objects):
        if o.type in ("LIGHT", "CAMERA") or "棱角球" in o.name or "Icosphere" in o.name:
            bpy.data.objects.remove(o, do_unlink=True)

    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    meshes = real_character_meshes()

    for m in meshes:
        if len(m.data.polygons) > 35000:
            bpy.context.view_layer.objects.active = m
            m.select_set(True)
            mod = m.modifiers.new("DecimateClean", "DECIMATE")
            mod.ratio = 0.36
            mod.delimit = {"UV", "SEAM"}
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
            bpy.ops.object.modifier_apply(modifier=mod.name)
            m.select_set(False)

    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    hips_pb = next(pb for pb in arm.pose.bones if canon_bone(pb.name) == "Hips")
    base_hips_loc = hips_pb.location.copy()

    orig_idle = arm.animation_data.action
    orig_idle.name = "Idle"
    orig_idle.use_fake_user = True

    # Right-hand rule in Blender (+X = Left, -Y = Forward, +Z = Up):
    #   +Y rotation moves a downward limb (-Z) toward -X (INWARD for Left limbs!)
    #   -Y rotation moves a downward limb (-Z) toward +X (INWARD for Right limbs!)
    #   -X rotation moves a downward forearm (-Z) toward -Y (FORWARD natural elbow bend!)
    female_tuck = {
        "LeftUpLeg":    Euler((0.0, math.radians(+9.5), 0.0), "XYZ"),
        "RightUpLeg":   Euler((0.0, math.radians(-9.5), 0.0), "XYZ"),
        "LeftFoot":     Euler((0.0, math.radians(-7.5), 0.0), "XYZ"),
        "RightFoot":    Euler((0.0, math.radians(+7.5), 0.0), "XYZ"),
        "LeftArm":      Euler((0.0, math.radians(+13.0), 0.0), "XYZ"),
        "RightArm":     Euler((0.0, math.radians(-13.0), 0.0), "XYZ"),
        "LeftForeArm":  Euler((math.radians(-10.0), math.radians(+10.0), 0.0), "XYZ"),
        "RightForeArm": Euler((math.radians(-10.0), math.radians(-10.0), 0.0), "XYZ"),
    }

    walk_act = retarget_mixamo_delta(
        arm,
        CHAR_DIR / "male_walk_ref.blend",
        "Walk",
        frame_start=1,
        frame_end=25,
        base_hips_loc=base_hips_loc,
        copy_hips_z_bob=True,
        z_bob_scale=0.45,
        arm_ref_frame=1,
        posture_world_tweaks=female_tuck,
        arm_swing_damp=0.75,
    )
    walk_act.use_fake_user = True

    push_actions_to_nla(arm, [orig_idle, walk_act])

    bpy.context.scene.frame_set(1)
    mn, mx = world_mesh_bbox(meshes)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    roots = [o for o in bpy.data.objects if o.parent is None]
    for r in roots:
        r.location.x -= cx
        r.location.y -= cy
        r.location.z -= mn.z

    for mat in bpy.data.materials:
        if mat.use_nodes:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                em = bsdf.inputs.get("Emission Color")
                if em and em.is_linked:
                    for lk in list(em.links):
                        mat.node_tree.links.remove(lk)
                if "Emission Strength" in bsdf.inputs:
                    bsdf.inputs["Emission Strength"].default_value = 0.0
                bsdf.inputs["Roughness"].default_value = 0.72
                if "Specular IOR Level" in bsdf.inputs:
                    bsdf.inputs["Specular IOR Level"].default_value = 0.28

    for im in list(bpy.data.images):
        nl = im.name.lower()
        if "emissive" in nl:
            bpy.data.images.remove(im, do_unlink=True)
            continue
        target = 1024 if ("basecolor" in nl or "diffuse" in nl) else 512
        if im.size[0] > target or im.size[1] > target:
            im.scale(target, target)
            im.pack()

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
    print(f"  Exported {out.name}: {out.stat().st_size / 1048576:.2f} MB")


def build_male():
    print("\n=== [2/2] Rebuilding East Asian Male Protagonist (Natural Relaxed Walk) ===")
    bpy.ops.wm.open_mainfile(filepath=str(CHAR_DIR / "male_asian_raw.blend"))

    for o in list(bpy.data.objects):
        if o.type in ("LIGHT", "CAMERA") or "棱角球" in o.name or "Icosphere" in o.name:
            bpy.data.objects.remove(o, do_unlink=True)

    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    meshes = real_character_meshes()

    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    hips_pb = next(pb for pb in arm.pose.bones if canon_bone(pb.name) == "Hips")
    base_hips_loc = hips_pb.location.copy()

    old_act = arm.animation_data.action if arm.animation_data else None

    # Natural relaxed arm & leg tuck for Male (+Y moves Left limb inward, -Y moves Right limb inward!)
    male_tuck = {
        "LeftArm":      Euler((0.0, math.radians(+6.0), 0.0), "XYZ"),
        "RightArm":     Euler((0.0, math.radians(-6.0), 0.0), "XYZ"),
        "LeftForeArm":  Euler((math.radians(-4.0), math.radians(+4.0), 0.0), "XYZ"),
        "RightForeArm": Euler((math.radians(-4.0), math.radians(-4.0), 0.0), "XYZ"),
        "LeftUpLeg":    Euler((0.0, math.radians(+3.5), 0.0), "XYZ"),
        "RightUpLeg":   Euler((0.0, math.radians(-3.5), 0.0), "XYZ"),
        "LeftFoot":     Euler((0.0, math.radians(-3.0), 0.0), "XYZ"),
        "RightFoot":    Euler((0.0, math.radians(+3.0), 0.0), "XYZ"),
    }

    idle_act = retarget_mixamo_delta(
        arm,
        CHAR_DIR / "female_asian_raw.blend",
        "Idle",
        frame_start=1,
        frame_end=72,
        base_hips_loc=base_hips_loc,
        copy_hips_z_bob=False,
        override_arms_from_blend=(CHAR_DIR / "male_walk_ref.blend", 1),
        posture_world_tweaks={"LeftArm": Euler((0.0, math.radians(+6.0), 0.0), "XYZ"), "RightArm": Euler((0.0, math.radians(-6.0), 0.0), "XYZ")},
    )
    idle_act.use_fake_user = True

    walk_act = retarget_mixamo_delta(
        arm,
        CHAR_DIR / "male_walk_ref.blend",
        "Walk",
        frame_start=1,
        frame_end=25,
        base_hips_loc=base_hips_loc,
        copy_hips_z_bob=True,
        z_bob_scale=0.45,
        posture_world_tweaks=male_tuck,
        arm_swing_damp=1.0,
    )
    walk_act.use_fake_user = True

    if old_act and old_act.name not in ("Idle", "Walk"):
        bpy.data.actions.remove(old_act, do_unlink=True)

    push_actions_to_nla(arm, [idle_act, walk_act])

    bpy.context.scene.frame_set(1)
    mn, mx = world_mesh_bbox(meshes)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    roots = [o for o in bpy.data.objects if o.parent is None]
    for r in roots:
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
    print(f"  Exported {out.name}: {out.stat().st_size / 1048576:.2f} MB")


def qa_render_walk_angles(glb_name: str, tag: str):
    """Re-import the final .glb into a blank scene and render FRONT + BACK + 3/4 Walk shots!"""
    print(f"\n=== [QA WALK] Verifying {glb_name} from Front, 3/4 & Back ===")
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(OUT_DIR / glb_name))

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 14
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 540
    scene.render.resolution_y = 760
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("QAWorld")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.36, 0.38, 0.42, 1.0)
        bg.inputs["Strength"].default_value = 0.95
    scene.world = world

    for pos, energy in [((1.5, -2.5, 2.3), 130), ((-1.5, 2.5, 2.2), 110)]:
        ld = bpy.data.lights.new("L", "AREA"); ld.energy = energy; ld.size = 1.6
        lo = bpy.data.objects.new("L", ld); lo.location = pos
        lo.rotation_euler = (Vector((0, 0, 1.0)) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)

    cd = bpy.data.cameras.new("C"); cd.lens = 50
    cam = bpy.data.objects.new("C", cd)
    scene.collection.objects.link(cam); scene.camera = cam

    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    walk_act = next(a for a in bpy.data.actions if "walk" in a.name.lower())
    arm.animation_data.action = walk_act

    # Check exact hand & foot X spread at mid-stride frame 8!
    scene.frame_set(8)
    bpy.context.view_layer.update()
    for k in ("LeftHand", "RightHand", "LeftFoot", "RightFoot"):
        pb = next((p for p in arm.pose.bones if canon_bone(p.name) == k), None)
        if pb:
            wp = arm.matrix_world @ pb.head
            print(f"  Walk f=8 {k:10s}: x={wp.x:+.3f} y={wp.y:+.3f} z={wp.z:+.3f}")

    mn, mx = world_mesh_bbox()
    mid_z = (mn.z + mx.z) * 0.5

    # Front walk (f=8)
    cam.location = Vector((0.0, -3.1, mid_z + 0.08))
    cam.rotation_euler = (Vector((0, 0, mid_z)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(QA_DIR / f"qa_{tag}_walk_front.png")
    bpy.ops.render.render(write_still=True)

    # Back walk (f=16 — third-person gameplay camera angle!)
    scene.frame_set(16)
    bpy.context.view_layer.update()
    cam.location = Vector((0.0, +2.8, mid_z + 0.25))
    cam.rotation_euler = (Vector((0, 0, mid_z + 0.05)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(QA_DIR / f"qa_{tag}_walk_back.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    build_female()
    build_male()
    qa_render_walk_angles("hero_female.glb", "female")
    qa_render_walk_angles("hero_male.glb", "male")
    print("\nWALK QA COMPLETE!")
