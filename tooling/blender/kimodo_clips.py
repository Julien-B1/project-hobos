"""
Kimodo clips of the shared animation library, from text-to-motion.

`tooling/kimodo/generate.py` (host GPU, Kimodo's own environment) writes
each clip as a SOMA BVH (77 joints, standard T-pose at rest, 30 fps) and a
JSON sidecar into `assets-src/animations/kimodo/`. `add_clips(arm)` brings
them onto the library armature with the same conversion as the models'
own clips (`humanoid.py`):

1. the BVH is imported (centimetres to metres; Blender axes: faces -Y,
   +X is its left, as the reference);
2. SOMA joints get their reference names (`SOMA`); the others (second
   neck joint, jaw, eyes, metacarpals, end joints) are renamed out of the
   way and follow their parent;
3. the clip is sampled (model-space rotations), the SOMA armature is
   normalised to the reference skeleton (`humanoid.normalise`);
4. samples are resampled from 30 to the library's 24 fps (slerp; loops
   are cut on a whole number of frames at both rates) and written on the
   library armature (`humanoid.write_actions`); the hips' moves around
   their rest position are scaled from SOMA's hip height to the library's.

`rules()` returns what the game knows about each clip (`clips.json`
`rule`), merged into `humanoid.clips.json`. Walk-like cycles have no
`loop` rule: the game plays them by gait, `loop` makes a standing pose.
"""
import json
import os

import bpy
from mathutils import Vector

import humanoid

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SOURCE = os.path.join(ROOT, "assets-src", "animations", "kimodo")
MANIFEST = os.path.join(ROOT, "tooling", "kimodo", "clips.json")

FPS = 24


def _soma():
    """SOMA 77 joint name -> reference bone name (without prefix)."""
    out = {
        "Hips": "Hips",
        "Spine1": "Spine",
        "Spine2": "Spine1",
        "Chest": "Spine2",
        "Neck1": "Neck",
        "Head": "Head",
    }
    for side in ("Left", "Right"):
        for name in ("Shoulder", "Arm", "ForeArm", "Hand"):
            out[side + name] = side + name
        for k in (1, 2, 3):
            out[f"{side}HandThumb{k}"] = f"{side}HandThumb{k}"
        # SOMA's first finger joint is the metacarpal: its knuckles are joint 2.
        for finger in ("Index", "Middle", "Ring", "Pinky"):
            for k in (1, 2, 3):
                out[f"{side}Hand{finger}{k + 1}"] = f"{side}Hand{finger}{k}"
        out[side + "Leg"] = side + "UpLeg"
        out[side + "Shin"] = side + "Leg"
        out[side + "Foot"] = side + "Foot"
        out[side + "ToeBase"] = side + "ToeBase"
    return out


SOMA = _soma()


def manifest():
    with open(MANIFEST) as f:
        return json.load(f)["clips"]


def _resample(frames, source_fps, target_fps):
    """Samples at `target_fps` (slerp between source frames; hips lerp)."""
    span = (len(frames) - 1) / source_fps
    count = int(span * target_fps + 1e-6) + 1
    out = []
    for i in range(count):
        x = i * source_fps / target_fps
        k = min(int(x), len(frames) - 2)
        w = x - k
        (ra, ha, fa), (rb, hb, fb) = frames[k], frames[k + 1]
        rotations = {}
        for name, ma in ra.items():
            rotations[name] = ma.to_quaternion().slerp(rb[name].to_quaternion(), w).to_matrix()
        out.append((rotations, ha.lerp(hb, w), fa + (fb - fa) * w))
    return out


def _import(name):
    """Import one clip's BVH as an armature with reference bone names; returns (armature, action)."""
    objects, actions = set(bpy.data.objects), set(bpy.data.actions)
    bpy.ops.import_anim.bvh(
        filepath=os.path.join(SOURCE, f"{name}.bvh"),
        global_scale=0.01,
        rotate_mode="NATIVE",
        use_fps_scale=False,
        update_scene_fps=False,
        update_scene_duration=False,
    )
    arm = next(o for o in bpy.data.objects if o not in objects and o.type == "ARMATURE")
    action = next(a for a in bpy.data.actions if a not in actions)
    for bone in arm.data.bones:
        ref = SOMA.get(bone.name)
        bone.name = humanoid.PREFIX + ref if ref else "soma_" + bone.name
    return arm, action


def add_clips(library):
    """Write every Kimodo clip on the `library` armature (at rest)."""
    lib_hips = library.data.bones[humanoid.PREFIX + "Hips"].head_local.copy()
    scene = bpy.context.scene
    for name in manifest():
        if not os.path.exists(os.path.join(SOURCE, f"{name}.bvh")):
            print(f"kimodo_clips warning: {name}: not generated, skipped")
            continue
        with open(os.path.join(SOURCE, f"{name}.json")) as f:
            meta = json.load(f)
        arm, source = _import(name)
        bpy.context.view_layer.objects.active = arm
        samples = humanoid.sample_actions(arm, [source])[source.name]
        conversion = humanoid.normalise(arm)
        hips = arm.data.bones[humanoid.PREFIX + "Hips"].head_local.copy()
        ratio = lib_hips.z / hips.z
        frames = [
            (rotations, lib_hips + (h - hips) * ratio, foot * ratio)
            for rotations, h, foot in _resample(samples, meta["fps"], FPS)
        ]
        conversion["foot_rest"] *= ratio
        bpy.data.objects.remove(arm)
        bpy.data.actions.remove(source)
        bpy.context.view_layer.objects.active = library
        humanoid.write_actions(library, {name: frames}, conversion)
        if name not in bpy.data.actions:
            raise RuntimeError(f"kimodo clip {name} clashes with an existing action name")
        print(f"kimodo_clips: {name}: {len(frames)} frames at {FPS} fps (hips x{ratio:.3f})")
    scene.frame_set(1)


def rules():
    """Game rules of the Kimodo clips (see `animationLibrary.ts` ClipRule)."""
    out = {}
    for name, spec in manifest().items():
        if not os.path.exists(os.path.join(SOURCE, f"{name}.bvh")):
            continue
        if spec.get("rule"):
            out[name] = spec["rule"]
    return out
