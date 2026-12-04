#!/usr/bin/env python3
"""Build glitch-free, iOS-safe, photorealistic East Asian characters for Tokyo Alleyway:
  1. assets/clerk.glb        (Renderpeople Mei — East Asian woman, facing +Z in Three.js, 1024 WebP)
  2. assets/hero_female.glb  (East Asian woman — Mixamo rig, Idle + Walk via rest-delta retargeting, NO Draco!)
  3. assets/hero_male.glb    (East Asian man Ch31 — Mixamo rig, Idle + Walk via rest-delta retargeting, NO Draco!)
Automatically re-imports every final .glb into a fresh empty Blender scene and renders
head-to-toe Idle, Face Close-up, and 3/4 Mid-stride Walk QA frames.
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


def build_clerk():
    print("\n=== [1/3] Building Asian Konbini Clerk (Renderpeople Mei) ===")
    bpy.ops.wm.open_mainfile(filepath=str(CHAR_DIR / "clerk_asian_raw.blend"))

    for o in list(bpy.data.objects):
        if o.type in ("LIGHT", "CAMERA") or "棱角球" in o.name or "Icosphere" in o.name:
            bpy.data.objects.remove(o, do_unlink=True)

    meshes = real_character_meshes()
    for m in meshes:
        if len(m.data.polygons) > 25000:
            bpy.context.view_layer.objects.active = m
            m.select_set(True)
            mod = m.modifiers.new("DecimateQA", "DECIMATE")
            mod.ratio = 26000.0 / len(m.data.polygons)
            mod.delimit = {"UV", "SEAM"}
            bpy.ops.object.modifier_apply(modifier=mod.name)
            m.select_set(False)
            print(f"  Decimated {m.name} -> {len(m.data.polygons)} polys")

    # Mei originally faces +X; rotate -90 deg around world Z so she faces -Y in Blender (+Z in Three.js)
    roots = [o for o in bpy.data.objects if o.parent is None]
    for r in roots:
        r.rotation_mode = "XYZ"
        r.rotation_euler.z -= math.pi * 0.5
    bpy.context.view_layer.update()

    # Ground feet cleanly at Z=0, center X/Y at 0
    mn, mx = world_mesh_bbox(meshes)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    for r in roots:
        r.location.x -= cx
        r.location.y -= cy
        r.location.z -= mn.z
    bpy.context.view_layer.update()
    mn2, mx2 = world_mesh_bbox(meshes)
    print(f"  Clerk grounded bbox: min={tuple(round(v,3) for v in mn2)} max={tuple(round(v,3) for v in mx2)} h={mx2.z-mn2.z:.3f}m")

    for mat in bpy.data.materials:
        if mat.use_nodes:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                bsdf.inputs["Roughness"].default_value = 0.78
                if "Specular IOR Level" in bsdf.inputs:
                    bsdf.inputs["Specular IOR Level"].default_value = 0.25
    for im in bpy.data.images:
        if im.size[0] > 1024 or im.size[1] > 1024:
            im.scale(1024, 1024)
            im.pack()

    out = OUT_DIR / "clerk.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_lights=False,
        export_cameras=False,
        export_image_format="WEBP",
        export_image_quality=84,
        export_draco_mesh_compression_enable=False,
    )
    print(f"  Exported {out.name}: {out.stat().st_size / 1048576:.2f} MB")


def retarget_mixamo_delta(
    tgt_arm,
    src_blend_path: Path,
    new_action_name: str,
    frame_start: int,
    frame_end: int,
    base_hips_loc: Vector,
    copy_hips_z_bob: bool = True,
    z_bob_scale: float = 0.65,
    arm_ref_frame: int | None = None,
    override_arms_from_blend: tuple[Path, int] | None = None,
):
    """Gold-standard world-space REST-DELTA retargeting between Mixamo armatures.
    - When arm_ref_frame is set (e.g. T-pose source -> A-pose target like hero_female),
      upper-limb deltas are measured relative to the source's hanging-arm pose at arm_ref_frame
      so A-pose arms swing cleanly forward/back instead of double-dropping behind the torso!
    - When override_arms_from_blend=(blend_path, frame) is set (e.g. A-pose Idle -> T-pose Male),
      arm/hand bones take the natural hanging-arm pose from that T-pose source frame!"""
    ARM_BONES = {
        "LeftShoulder", "RightShoulder",
        "LeftArm", "RightArm",
        "LeftForeArm", "RightForeArm",
        "LeftHand", "RightHand",
    }

    with bpy.data.libraries.load(str(src_blend_path), link=False) as (data_from, data_to):
        data_to.objects = [n for n in data_from.objects if n in ("Sketchfab_model", "RootNode", "Object_2", "Object_4") or n.endswith(".fbx")]
    loaded = [o for o in data_to.objects if o is not None]
    for o in loaded:
        bpy.context.scene.collection.objects.link(o)
    src_arm = next((o for o in loaded if o.type == "ARMATURE"), None)
    if not src_arm:
        raise RuntimeError(f"Could not find source armature in {src_blend_path}")

    # Optional secondary T-pose blend for natural hanging arm rotations (used for Male Idle!)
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

    # Precompute rest world 3x3 rotations for source & target bones
    src_world_rot = src_arm.matrix_world.to_3x3().normalized()
    tgt_world_rot = tgt_arm.matrix_world.to_3x3().normalized()
    tgt_world_rot_inv = tgt_world_rot.inverted()

    src_by_canon = {}
    src_rest_w = {}
    for b in src_arm.data.bones:
        cb = canon_bone(b.name)
        src_by_canon[cb] = b.name
        src_rest_w[cb] = (src_world_rot @ b.matrix_local.to_3x3().normalized())

    # If arm_ref_frame is specified (T-pose Walk -> A-pose Female), capture source arm pose at neutral stance!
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

    matched_count = sum(1 for bn in ordered_tgt_bones if canon_bone(bn) in src_by_canon and canon_bone(bn) != "_rootJoint")
    print(f"  [{new_action_name}] Rest-delta retargeting {matched_count} Mixamo bones across frames {frame_start}..{frame_end}")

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
    print("\n=== [2/3] Building East Asian Female Protagonist (Hero Female) ===")
    bpy.ops.wm.open_mainfile(filepath=str(CHAR_DIR / "female_asian_raw.blend"))

    for o in list(bpy.data.objects):
        if o.type in ("LIGHT", "CAMERA") or "棱角球" in o.name or "Icosphere" in o.name:
            bpy.data.objects.remove(o, do_unlink=True)

    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    meshes = real_character_meshes()

    # Clean UV-preserving decimation BEFORE Armature modifier so face has ZERO seam cracks!
    for m in meshes:
        if len(m.data.polygons) > 35000:
            bpy.context.view_layer.objects.active = m
            m.select_set(True)
            mod = m.modifiers.new("DecimateClean", "DECIMATE")
            mod.ratio = 0.36
            mod.delimit = {"UV", "SEAM"}
            # Move Decimate ABOVE Armature modifier!
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
            bpy.ops.object.modifier_apply(modifier=mod.name)
            m.select_set(False)
            print(f"  Cleanly decimated {m.name} -> {len(m.data.polygons)} polys")

    # Record her exact natural Idle hips local location at frame 1
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    hips_pb = next(pb for pb in arm.pose.bones if canon_bone(pb.name) == "Hips")
    base_hips_loc = hips_pb.location.copy()
    print("  Female natural idle hips local loc:", tuple(round(v, 3) for v in base_hips_loc))

    # Keep her native Standing Idle as 'Idle'
    orig_idle = arm.animation_data.action
    orig_idle.name = "Idle"
    orig_idle.use_fake_user = True

    # Retarget Walk with rest-delta math + arm_ref_frame=8 (neutral hanging arms for A-pose Female!)
    walk_act = retarget_mixamo_delta(
        arm,
        CHAR_DIR / "mixamo_walk_ref.blend",
        "Walk",
        frame_start=1,
        frame_end=34,
        base_hips_loc=base_hips_loc,
        copy_hips_z_bob=True,
        z_bob_scale=0.6,
        arm_ref_frame=8,
    )
    walk_act.use_fake_user = True

    push_actions_to_nla(arm, [orig_idle, walk_act])

    # Ground her feet cleanly at Z=0 in Idle
    bpy.context.scene.frame_set(1)
    mn, mx = world_mesh_bbox(meshes)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    roots = [o for o in bpy.data.objects if o.parent is None]
    for r in roots:
        r.location.x -= cx
        r.location.y -= cy
        r.location.z -= mn.z
    bpy.context.view_layer.update()
    mn2, mx2 = world_mesh_bbox(meshes)
    print(f"  Female grounded bbox: min={tuple(round(v,3) for v in mn2)} max={tuple(round(v,3) for v in mx2)} h={mx2.z-mn2.z:.3f}m")

    # Disable glowing emissive + crisp 1024/512 WebP textures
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
    print("\n=== [3/3] Building East Asian Male Protagonist (Hero Male Ch31) ===")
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
    print("  Male natural hips local loc:", tuple(round(v, 3) for v in base_hips_loc))

    old_act = arm.animation_data.action if arm.animation_data else None

    idle_act = retarget_mixamo_delta(
        arm,
        CHAR_DIR / "female_asian_raw.blend",
        "Idle",
        frame_start=1,
        frame_end=72,
        base_hips_loc=base_hips_loc,
        copy_hips_z_bob=False,
        override_arms_from_blend=(CHAR_DIR / "mixamo_walk_ref.blend", 8),
    )
    idle_act.use_fake_user = True

    walk_act = retarget_mixamo_delta(
        arm,
        CHAR_DIR / "mixamo_walk_ref.blend",
        "Walk",
        frame_start=1,
        frame_end=34,
        base_hips_loc=base_hips_loc,
        copy_hips_z_bob=True,
        z_bob_scale=0.6,
    )
    walk_act.use_fake_user = True

    if old_act and old_act.name not in ("Idle", "Walk"):
        bpy.data.actions.remove(old_act, do_unlink=True)

    push_actions_to_nla(arm, [idle_act, walk_act])

    # Ground feet cleanly at Z=0 in Idle
    bpy.context.scene.frame_set(1)
    mn, mx = world_mesh_bbox(meshes)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    roots = [o for o in bpy.data.objects if o.parent is None]
    for r in roots:
        r.location.x -= cx
        r.location.y -= cy
        r.location.z -= mn.z
    bpy.context.view_layer.update()
    mn2, mx2 = world_mesh_bbox(meshes)
    print(f"  Male grounded bbox: min={tuple(round(v,3) for v in mn2)} max={tuple(round(v,3) for v in mx2)} h={mx2.z-mn2.z:.3f}m")

    # Clean up 1-channel specularGlossiness nodes so WebP exports with ZERO errors!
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


def qa_render_reimported_glb(glb_name: str, tag: str, has_walk: bool = True):
    print(f"\n=== [QA RE-IMPORT] Verifying final {glb_name} ===")
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(OUT_DIR / glb_name))

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 640
    scene.render.resolution_y = 800
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("QAWorld")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.35, 0.37, 0.42, 1.0)
        bg.inputs["Strength"].default_value = 0.9
    scene.world = world

    kl = bpy.data.lights.new("Key", "AREA")
    kl.energy = 140
    kl.size = 1.6
    ko = bpy.data.objects.new("Key", kl)
    ko.location = (1.2, -2.2, 2.2)
    ko.rotation_euler = (Vector((0, 0, 1.1)) - ko.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(ko)

    cam_d = bpy.data.cameras.new("QACam")
    cam_d.lens = 50
    cam = bpy.data.objects.new("QACam", cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam

    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    acts = list(bpy.data.actions)
    print(f"  Re-imported {glb_name}: actions={[a.name for a in acts]}")

    # Shot 1: Full-body Front Idle
    idle_act = next((a for a in acts if "idle" in a.name.lower()), acts[0] if acts else None)
    if arm and idle_act:
        if not arm.animation_data:
            arm.animation_data_create()
        arm.animation_data.action = idle_act
        scene.frame_set(5)
    mn, mx = world_mesh_bbox()
    h = mx.z - mn.z
    mid_z = (mn.z + mx.z) * 0.5
    print(f"  Re-imported Idle bbox: min={tuple(round(v,3) for v in mn)} max={tuple(round(v,3) for v in mx)} h={h:.3f}m")
    cam.location = Vector((0.35, -3.1, mid_z + 0.1))
    cam.rotation_euler = (Vector((0.0, 0.0, mid_z)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(QA_DIR / f"qa_{tag}_idle.png")
    bpy.ops.render.render(write_still=True)

    # Shot 2: Close-up Face
    cam.location = Vector((0.12, -0.78, mx.z - 0.16))
    cam.rotation_euler = (Vector((0.0, 0.0, mx.z - 0.17)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(QA_DIR / f"qa_{tag}_face.png")
    bpy.ops.render.render(write_still=True)

    # Shot 3: 3/4 Mid-stride Walk (frame 10)
    if has_walk and arm:
        walk_act = next((a for a in acts if "walk" in a.name.lower()), None)
        if walk_act:
            arm.animation_data.action = walk_act
            scene.frame_set(10)
            mn_w, mx_w = world_mesh_bbox()
            print(f"  Re-imported Walk f=10 bbox: min={tuple(round(v,3) for v in mn_w)} max={tuple(round(v,3) for v in mx_w)} h={mx_w.z-mn_w.z:.3f}m")
            mid_w = (mn_w.z + mx_w.z) * 0.5
            cam.location = Vector((1.9, -2.5, mid_w + 0.1))
            cam.rotation_euler = (Vector((0.0, 0.0, mid_w)) - cam.location).to_track_quat("-Z", "Y").to_euler()
            scene.render.filepath = str(QA_DIR / f"qa_{tag}_walk.png")
            bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    build_clerk()
    build_female()
    build_male()
    qa_render_reimported_glb("clerk.glb", "clerk", has_walk=False)
    qa_render_reimported_glb("hero_female.glb", "female", has_walk=True)
    qa_render_reimported_glb("hero_male.glb", "male", has_walk=True)
    print("\nALL 3 ASIAN CHARACTERS REBUILT & VERIFIED!")
