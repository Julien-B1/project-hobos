"""Build the goblin's own looping sword guard on its Mixamo skeleton.

Run through `make models`. The source stays untouched; the output carries
the baked `goblin_combat_idle` clip and proportion-specific weapon sockets.
Blender coordinates: +Z up, -Y forward; distances in model units (~1 high).
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import humanoid
import pose_solver
from combat_clips import neutral
from pose_solver import P, V, pose

FPS = 24
LAST = 97
CLIP = "goblin_combat_idle"
# Leg (hip to ankle) and arm (shoulder to wrist) of the body the guard was
# authored on, in model units.
REFERENCE_LEG = 0.41
REFERENCE_ARM = 0.256


def sample_locomotion():
    """Carry the shared walking/running lower body into model-space baking."""
    source = humanoid.load_normalised("assets-src/models/wizard.glb", keep_actions=True)
    height = source.data.bones[humanoid.PREFIX + "Hips"].head_local.z
    samples = {}
    for name in ("walk.001", "run.001"):
        action = bpy.data.actions[name]
        source.animation_data.action = action
        frames = []
        first, last = (int(f) for f in action.frame_range)
        for f in range(first, last + 1):
            bpy.context.scene.frame_set(f)
            frames.append({b.name: (b.rotation_quaternion.copy(), b.location.copy()) for b in source.pose.bones})
        samples[name] = frames
    return height, samples


def armed_locomotion(arm, guard, height, samples):
    """Bake the shared gait with the sword arm and trunk held in the guard.

    The weapon hand must not inherit the unarmed arm swing. Keeping the
    upper body together preserves blade clearance from both torso and head.
    The free arm still swings, while the hips and legs keep the source gait.
    """
    arm.animation_data.action = guard
    bpy.context.scene.frame_set(1)
    fixed = {b.name: b.rotation_quaternion.copy() for b in arm.pose.bones}
    ratio = arm.data.bones[humanoid.PREFIX + "Hips"].head_local.z / height
    for name, frames in samples.items():
        action = bpy.data.actions.new("goblin_" + name.split('.')[0])
        arm.animation_data.action = action
        for f, sample in enumerate(frames, 1):
            for b in arm.pose.bones:
                short = humanoid.reference_name(b.name)
                if not short:
                    continue
                q, location = sample[b.name]
                held = short.startswith("Right") and not short.endswith(("UpLeg", "Leg", "Foot", "ToeBase"))
                held = held or short in ("Spine", "Spine1", "Spine2", "Neck", "Head")
                b.rotation_quaternion = fixed[b.name] if held else q
                b.keyframe_insert("rotation_quaternion", frame=f)
                if short == "Hips":
                    b.location = location * ratio
                    b.keyframe_insert("location", frame=f)
        action.use_fake_user = True
    arm.animation_data.action = guard



class GoblinRig(pose_solver.Rig):
    """The goblin's long palms need the grip farther from the wrist."""

    def grip_offset(self, side, hand):
        fingers, normal = hand.col[0], hand.col[2]
        palm = -normal if side == "R" else normal
        return fingers * 0.078 + palm * 0.018

    def solve_arm(self, s, spec, root, hint, chest, delta, heads):
        """Keep one continuous elbow plane instead of a two-degree search grid."""
        axis = (spec[s + "_grip"] - root).normalized()
        base = pose_solver.perp(hint, axis).normalized()
        if not hasattr(self, "guard_swivel"):
            self.guard_swivel = {}
        if s not in self.guard_swivel:
            # The human solver favours blade direction and reach. For this
            # long hand, also prefer a straight wrist over a sideways bend.
            def cost(angle):
                side = Matrix.Rotation(angle, 3, axis) @ base
                result = self.arm_at(s, spec, root, side, chest, delta, heads)
                bend = math.degrees(result["forearm"].angle(result["hand"].col[0]))
                return ((result["error"] / 10) ** 2 + (result["inside"] / 0.01) ** 2
                        + (result["shoulder"] / 0.1) ** 2 + (bend / 12) ** 2
                        + 0.4 * (result["twist"] / pose_solver.ROLL_LIMIT) ** 2
                        + 0.1 * angle ** 2)
            angles = [math.radians(a) for a in range(-100, 101)]
            self.guard_swivel[s] = min(angles, key=cost)
        side = Matrix.Rotation(self.guard_swivel[s], 3, axis) @ base
        result = self.arm_at(s, spec, root, side, chest, delta, heads)
        self.swivel[s], self.roll[s] = side, result["twist"]
        return result


def build(source):
    """Normalise the source and bake a four-second guard, feet fixed."""
    height, locomotion = sample_locomotion()
    arm = humanoid.load_normalised(source)
    rig = GoblinRig(arm)
    pose_solver.add_sockets(arm, rig)
    # An asymmetric, low guard: right foot forward, free hand up, eyes on
    # the opponent. Targets were authored on a body with the reference
    # measures below; they follow the model's own legs, arms and shoulders.
    legs = (rig.head("R_UpperLeg").z - rig.head("R_Foot").z) / REFERENCE_LEG
    arms = (rig.head("R_UpperArm") - rig.head("R_Hand")).length / REFERENCE_ARM
    shoulder = rig.head("R_UpperArm").z

    def hand(left, forward, below):
        """Grip target from offsets authored on the reference body."""
        return P(left * arms, forward * arms, shoulder - 0.055 * legs - below * arms)

    def guard(breath=0.0, shift=0.0):
        return pose(
            neutral(),
            hips_pos=Vector((0.006 * shift, 0.006, -0.055 - 0.006 * breath)) * legs,
            hips=(16, 5, 0.6 * shift),
            spine=(3, 6 + breath, 0),
            chest=(3, 3 + breath, -0.5 * shift),
            head=(-22 + shift, -5 - breath, 0),
            R_grip=hand(-0.10, 0.25 + 0.003 * shift, 0.152 + 0.003 * breath),
            R_axis=V(0.48, 0.15, 0.86 + 0.01 * breath),
            R_free=0.0,
            R_pole=V(-0.7, -0.4, -0.2),
            L_grip=hand(0.18, 0.14, 0.082 + 0.004 * breath),
            L_pole=V(0.8, -0.2, -0.5),
            R_ankle=P(-0.13 * legs, 0.11 * legs, rig.head("R_Foot").z),
            L_ankle=P(0.14 * legs, -0.08 * legs, rig.head("L_Foot").z),
            R_foot=(-10, 0),
            L_foot=(22, 0),
            R_curl=72.0,
            L_curl=42.0,
        )

    # Both ends hold the same pose with zero target velocity.
    keys = [(1, guard()), (25, guard(1, 1)), (49, guard(0, 0)),
            (73, guard(1, -1)), (LAST, guard())]
    action = rig.bake(CLIP, keys)
    # Make the loop exact, including any tiny stateful solver differences.
    arm.animation_data.action = action
    bpy.context.scene.frame_set(1)
    first = {b.name: (b.rotation_quaternion.copy(), b.location.copy()) for b in arm.pose.bones}
    bpy.context.scene.frame_set(LAST)
    for b in arm.pose.bones:
        b.rotation_quaternion, b.location = first[b.name]
        b.keyframe_insert("rotation_quaternion", frame=LAST)
        if b.name == humanoid.PREFIX + "Hips":
            b.keyframe_insert("location", frame=LAST)
    bpy.context.scene.render.fps = FPS
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = LAST
    validate(arm, rig)
    armed_locomotion(arm, action, height, locomotion)
    arm.animation_data.action = None
    for b in arm.pose.bones:
        b.rotation_quaternion = (1, 0, 0, 0)
        b.location = (0, 0, 0)
    bpy.context.view_layer.update()
    return arm, action


def validate(arm, rig):
    """Fail export for a broken seam, foot sliding, reach or joint limits."""
    positions, ends, previous = [], [], {}
    largest_step = 0.0
    for f in range(1, LAST + 1):
        bpy.context.scene.frame_set(f)
        # Tierce: the blade rises towards the centre from the right hand,
        # in front of the body, rather than pointing out to the right.
        axis = arm.pose.bones[pose_solver.GRIP_SOCKET].matrix.col[1].xyz.normalized()
        assert axis.x > 0.35 and axis.z > 0.75 and axis.y < -0.05, "Blade left the authored tierce guard"
        for b in arm.pose.bones:
            q = b.rotation_quaternion.normalized()
            if b.name in previous:
                largest_step = max(largest_step, math.degrees(previous[b.name].rotation_difference(q).angle))
            previous[b.name] = q
        positions.append([arm.pose.bones[humanoid.PREFIX + s + "Foot"].head.copy() for s in ("Left", "Right")])
        if f in (1, LAST):
            ends.append({b.name: b.matrix.copy() for b in arm.pose.bones})
    drift = max((p[s] - positions[0][s]).length for p in positions for s in (0, 1))
    seam = max(abs(ends[0][n][i][j] - ends[1][n][i][j]) for n in ends[0] for i in range(4) for j in range(4))
    warnings = sorted(set(w.split(": ", 1)[1] for w in rig.warnings))
    print(f"goblin: foot drift {drift:.6f}, loop seam {seam:.6f}, reach {rig.overreach:.6f}")
    print(f"goblin: largest idle rotation step {largest_step:.3f} degrees/frame")
    print(f"goblin: wrist {rig.report[CLIP]}")
    for warning in warnings:
        print("goblin warning:", warning)
    assert drift < 0.0001 and seam < 0.0001, "Guard must loop with planted feet"
    assert not warnings, "Guard violates the pose solver's checks"
    assert largest_step < 0.5, "Idle contains a visible rotation step"
    assert rig.report[CLIP]["wrist_bend"] < 12, "Sword wrist must stay close to the forearm line"


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:]
    build(args[0])
    humanoid.export_model(args[1], animations=True)
