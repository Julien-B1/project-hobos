"""
Generate the Kimodo clips of the shared animation library.

Kimodo (NVIDIA, text-to-motion diffusion, SOMA skeleton) runs on the host
GPU, outside Docker: it needs CUDA and its own virtual environment. Run it
with Kimodo's interpreter, from the repository root:

    ~/kimodo/.venv/bin/python tooling/kimodo/generate.py [names...] [--samples 4]

For each clip of `tooling/kimodo/clips.json`, several samples are drawn
(seeded, reproducible); every sample is kept in `tooling/.build/kimodo/`
(NPZ) and the best one is written to `assets-src/animations/kimodo/`:

- `<name>.bvh`: SOMA 77-joint BVH, standard T-pose at rest, 30 fps, Y up,
  centimetres; ready for `tooling/blender/kimodo_clips.py`;
- `<name>.json`: prompt, seed, sample, frame window, travel, stride speed,
  foot contacts (seconds, from Kimodo's contact labels).

Per clip (`clips.json`):
- one-shots: among the samples that move at least `LIVELY` times as much
  as the liveliest (the least jerk alone favours samples that barely act),
  the one with the smallest jerk peak against its median jerk (no snap);
- loops (`loop`): the cycle whose ends match best (poses and velocities)
  is cut out, within `cycle` seconds, after the first second (start-up);
  its last frames are blended into the frames before its start, so the
  last frame is the first one: the clip loops seamlessly;
- `root`: `inplace` removes the horizontal travel (straight line through
  the cycle's ends; the sway stays), `return` ramps the drift back to the
  start, `anchor` keeps the travel (start at the origin). A `return` clip
  is generated with a Kimodo `root2d` constraint on its last frame: back
  on its start point, facing its start heading turned by `turn` degrees
  (+ to the left), so the drift left to ramp is a few millimetres.
A clip's `pick` forces a sample instead of the best score; `samples`
overrides `--samples`; `cfg` sets Kimodo's guidance weights [text,
constraints] (default [2, 2]): more text weight when pinned poses damp
the gesture.

`start` and `end` pin a clip's first and last frames on another clip's
pose (Kimodo `fullbody` constraints): `"idle"` is the first frame of the
idle cycle, `"knockdown@last"` the last frame of `knockdown`, both put on
the origin. One-shots thus start and end on the pose the game blends
them from and to. An `end` pose is turned by `turn`. Generate the clips
a pose comes from first (their BVH is read).
"""
import argparse
import hashlib
import json
import os
import sys

import numpy as np
from scipy.spatial.transform import Rotation, Slerp

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MANIFEST = os.path.join(ROOT, "tooling", "kimodo", "clips.json")
RAW = os.path.join(ROOT, "tooling", ".build", "kimodo")
OUT = os.path.join(ROOT, "assets-src", "animations", "kimodo")

MODEL = "Kimodo-SOMA-RP-v1"
FPS = 30
# Frames blended at a loop's seam.
BLEND = 8
# Start-up skipped before a cycle may begin, seconds.
SKIP = 1.0
# A cycle's length in frames is a multiple of this: a whole number of
# frames at the library's 24 fps too (5 frames at 30 fps = 4 at 24).
STEP = 5
# A one-shot sample must move at least this share of the liveliest one.
LIVELY = 0.75


def seed_of(name):
    return int(hashlib.sha1(name.encode()).hexdigest()[:7], 16)


def features(joints, root):
    """Pose (joints around the root's ground point) and velocity, per frame."""
    rel = joints.copy()
    rel[:, :, 0] -= root[:, None, 0]
    rel[:, :, 2] -= root[:, None, 2]
    pose = rel.reshape(len(rel), -1)
    vel = np.gradient(joints, axis=0).reshape(len(joints), -1) * FPS
    return pose, vel


def best_cycle(joints, root, lo, hi):
    """(start, end, cost) of the best cycle: end frame matches start frame."""
    pose, vel = features(joints, root)
    first = max(int(SKIP * FPS), BLEND)
    best = None
    for a in range(first, len(joints) - lo):
        for b in range(a + lo + (-lo) % STEP, min(a + hi, len(joints) - 1) + 1, STEP):
            cost = np.mean((pose[a] - pose[b]) ** 2) + 0.01 * np.mean((vel[a] - vel[b]) ** 2)
            if best is None or cost < best[2]:
                best = (a, b, float(cost))
    return best


def slerp_rots(r0, r1, w):
    """Per-joint slerp between rotation matrix sets r0, r1 [J,3,3]."""
    out = np.empty_like(r0)
    for j in range(r0.shape[0]):
        pair = Rotation.from_matrix(np.stack([r0[j], r1[j]]))
        out[j] = Slerp([0, 1], pair)([w]).as_matrix()[0]
    return out


def smooth(x):
    return x * x * (3 - 2 * x)


def contacts_of(labels, fps):
    """Planted intervals [start, end] in seconds, per foot."""
    out = {}
    half = labels.shape[1] // 2
    for side, cols in (("left", labels[:, :half]), ("right", labels[:, half:])):
        down = cols.any(axis=1)
        spans, start = [], None
        for i, d in enumerate(down):
            if d and start is None:
                start = i
            if not d and start is not None:
                spans.append([round(start / fps, 4), round((i - 1) / fps, 4)])
                start = None
        if start is not None:
            spans.append([round(start / fps, 4), round((len(down) - 1) / fps, 4)])
        out[side] = spans
    return out


def pose_of(ref, turn=0.0):
    """
    Local rotations (77 joints, axis-angle) and hips height of a pose
    reference (`clip` or `clip@last`, see the module text), read from that
    clip's BVH in `assets-src/animations/kimodo/` (versioned, unlike the
    samples), turned by `turn` radians about the vertical.
    """
    from kimodo.exports.bvh import bvh_to_kimodo_motion
    from kimodo.skeleton.registry import build_skeleton

    name, _, at = ref.partition("@")
    motion, _ = bvh_to_kimodo_motion(os.path.join(OUT, f"{name}.bvh"), build_skeleton(77), standard_tpose=True)
    frame = -1 if at == "last" else 0
    local = np.asarray(motion["local_rot_mats"][frame].cpu()).copy()
    # The hips are the root joint (index 0): their local rotation is global.
    local[0] = Rotation.from_euler("y", turn).as_matrix() @ local[0]
    return Rotation.from_matrix(local).as_rotvec(), float(motion["root_positions"][frame][1])


def constraints_of(spec, frames):
    """
    Kimodo constraints of a clip: first and last poses (`start`, `end`);
    a `return` clip without an end pose ends on its start point, facing
    its start heading turned by `turn`.
    """
    turn = np.radians(spec.get("turn", 0))
    out = []
    for key, frame, angle in (("start", 0, 0.0), ("end", frames - 1, turn)):
        if key in spec:
            rotvec, height = pose_of(spec[key], angle)
            out.append(
                {
                    "type": "fullbody",
                    "frame_indices": [frame],
                    "local_joints_rot": [rotvec.tolist()],
                    "root_positions": [[0.0, height, 0.0]],
                }
            )
    if spec["root"] == "return" and "end" not in spec:
        out.append(
            {
                "type": "root2d",
                "frame_indices": [frames - 1],
                "smooth_root_2d": [[0.0, 0.0]],
                "global_root_heading": [[float(np.cos(turn)), float(np.sin(turn))]],
            }
        )
    return out


def process(spec, local, joints, root, labels):
    """Cut, loop and re-root one sample. Returns (local, root, labels, info, score)."""
    info = {}
    if spec.get("loop"):
        lo, hi = (int(round(s * FPS)) for s in spec["cycle"])
        a, b, cost = best_cycle(joints, root, lo, hi)
        k = min(BLEND, a)
        travel = root[b] - root[a]
        # Horizontal line through the cycle's ends, extended before the start.
        line = lambda t: root[a] + travel * (t - a) / (b - a)  # noqa: E731
        flat = root.copy()
        for t in range(a - k, b + 1):
            flat[t, [0, 2]] = root[t, [0, 2]] - line(t)[[0, 2]]
        local = local.copy()
        for j in range(1, k + 1):
            w = smooth(j / k)
            t, s = b - k + j, a - k + j
            local[t] = slerp_rots(local[t], local[s], w)
            flat[t] = flat[t] * (1 - w) + flat[s] * w
        local, root, labels = local[a : b + 1], flat[a : b + 1], labels[a : b + 1]
        speed = float(np.hypot(travel[0], travel[2]) / ((b - a) / FPS))
        info.update(window=[a, b], cost=round(cost, 6), stride_speed=round(speed, 4))
        score = cost
    else:
        root = root.copy()
        start = root[0].copy()
        root[:, [0, 2]] -= start[[0, 2]]
        end = root[-1, [0, 2]].copy()
        info["travel"] = [round(float(end[0]), 4), round(float(end[1]), 4)]
        # How much it acts: farthest joint from its first pose (around the
        # root's ground point), plus the farthest travel, metres.
        rel = joints - joints[:, :1] * np.array([1, 0, 1]) - (joints[0] - joints[0, :1] * np.array([1, 0, 1]))
        travel = np.hypot(root[:, 0], root[:, 2])
        peak = float(np.linalg.norm(rel, axis=2).max() + travel.max())
        # Snaps: highest jerk against the median jerk.
        jerk = np.linalg.norm(np.diff(joints, n=3, axis=0), axis=2).mean(axis=1)
        pop = float(jerk.max() / max(np.median(jerk), 1e-9))
        info.update(peak=round(peak, 3), pop=round(pop, 2))
        score = (peak, pop)
        if spec["root"] == "return":
            ramp = smooth(np.linspace(0, 1, len(root)))
            root[:, 0] -= end[0] * ramp
            root[:, 2] -= end[1] * ramp
    if spec.get("root") == "inplace" and not spec.get("loop"):
        raise ValueError("root 'inplace' is for loops")
    return local, root, labels, info, score


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("names", nargs="*", help="clips to generate (default: all)")
    parser.add_argument("--samples", type=int, default=4)
    parser.add_argument("--steps", type=int, default=100, help="denoising steps")
    parser.add_argument("--reprocess", action="store_true", help="reuse the samples kept in tooling/.build/kimodo (no generation)")
    args = parser.parse_args()

    import torch
    from kimodo import load_model
    from kimodo.constraints import load_constraints_lst
    from kimodo.exports.bvh import save_motion_bvh
    from kimodo.skeleton import SOMASkeleton30, global_rots_to_local_rots
    from kimodo.tools import seed_everything

    with open(MANIFEST) as f:
        clips = json.load(f)["clips"]
    names = args.names or list(clips)
    unknown = [n for n in names if n not in clips]
    if unknown:
        sys.exit(f"unknown clips: {unknown}")

    device = "cuda:0"
    model = load_model(MODEL, device=device, default_family="Kimodo")
    skeleton = model.skeleton
    if isinstance(skeleton, SOMASkeleton30):
        skeleton = skeleton.somaskel77.to(device)
    os.makedirs(OUT, exist_ok=True)

    for name in names:
        spec = clips[name]
        seed = spec.get("seed", seed_of(name))
        raw = os.path.join(RAW, name)
        if args.reprocess:
            kept = sorted(f for f in os.listdir(raw) if f.endswith(".npz"))
            loaded = [np.load(os.path.join(raw, f)) for f in kept]
            out = {k: np.stack([d[k] for d in loaded]) for k in loaded[0].files}
        else:
            seed_everything(seed)
            frames = int(round(spec["duration"] * FPS))
            constraints = load_constraints_lst(constraints_of(spec, frames), model.skeleton)
            guidance = {"cfg_type": "separated", "cfg_weight": spec["cfg"]} if "cfg" in spec else {}
            out = model(
                spec["prompt"],
                frames,
                constraint_lst=constraints,
                num_denoising_steps=args.steps,
                num_samples=spec.get("samples", args.samples),
                **guidance,
                post_processing=True,
                return_numpy=True,
            )
            os.makedirs(raw, exist_ok=True)
        results = []
        for i in range(len(out["posed_joints"])):
            joints = out["posed_joints"][i]
            glob = torch.from_numpy(out["global_rot_mats"][i]).to(device)
            local = global_rots_to_local_rots(glob, skeleton).cpu().numpy()
            root = joints[:, skeleton.root_idx, :].copy()
            if not args.reprocess:
                np.savez(os.path.join(raw, f"{name}_{i:02d}.npz"), **{k: v[i] for k, v in out.items()})
            results.append(process(spec, local, joints, root, out["foot_contacts"][i]))
        scores = [r[4] for r in results]
        if spec.get("loop"):
            best = int(np.argmin(scores))
        else:
            liveliest = max(peak for peak, _ in scores)
            best = min(
                (i for i, (peak, _) in enumerate(scores) if peak >= LIVELY * liveliest),
                key=lambda i: scores[i][1],
            )
        pick = spec.get("pick", best)
        local, root, labels, info, _ = results[pick]
        save_motion_bvh(
            os.path.join(OUT, f"{name}.bvh"),
            torch.from_numpy(local).to(device),
            torch.from_numpy(root).to(device),
            skeleton=skeleton,
            fps=FPS,
            standard_tpose=True,
        )
        meta = {
            "prompt": spec["prompt"],
            "model": MODEL,
            "seed": seed,
            "sample": pick,
            "scores": [round(s, 5) if spec.get("loop") else [round(x, 3) for x in s] for s in scores],
            "fps": FPS,
            "frames": len(local),
            "loop": bool(spec.get("loop")),
            "root": spec["root"],
            **info,
            "contacts": contacts_of(labels.astype(bool), FPS),
        }
        with open(os.path.join(OUT, f"{name}.json"), "w") as f:
            json.dump(meta, f, indent=2)
            f.write("\n")
        print(f"kimodo: {name} sample {pick} {info}", flush=True)


if __name__ == "__main__":
    main()
