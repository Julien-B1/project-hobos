# 2. What to continue

## Latest topic: gameplay rules (2026-12-04)

The owner set the Kimodo work aside and started gameplay. The rules he
decided are in the wiki page _Gameplay_ (simplified d20, four attributes,
runs of 4 loops in the manner of Slay the Spire and The Binding of
Isaac). Done: step 1 (wiki page), step 2 (data model in
`src/core/rules/`: seeded random, dice, character sheet, abilities) and
step 3 (combat turn in `combat.ts`: initiative, move, actions, attack of
opportunity). Then the owner asked for a combat prototype: `?map=arena`,
one fighter against one goblin on a flat grass map (`app/combat/`,
`CombatPanel.vue`, engine actors, `core/rules/enemyAi.ts`), and the port
of his GLSL toon shader (`toon-shader-threejs.zip`, kept out of the
repository) to the characters' node materials. Awaiting his feedback on
both. Agreed next step after that:

4. line of sight and height on the voxels.

Open questions for the owner: do areas hit the user's own side; what
each status does; the Item action waits for consumables. Nothing in
`render` or `app` uses the rules yet.

Content (classes, relics, enemies, prices, unlocks) is left for later:
wait for the owner. Numbers in the formulas are first values to tune.

## Latest topic: Kimodo animation library (2026-11-29)

Awaiting the owner's choices on wiring the new clips into the game:
which ones replace the Tripo idle / walk / run of the humans (stride
speeds are in the sidecars), which go to the action bar, and whether
foot IK should use Kimodo's foot contact labels instead of the ankle
height. Traversal clips (`hop`, `jump_down`, `climb_up`) and lying ones
keep their root travel: they need gameplay support (move the character
by the clip's travel) before use. The library grew from about 95 kB to
about 250 kB gzipped.

## Latest topic: goblin combat idle (2026-11-22)

Latest revision: match the owner's green annotated tierce direction and
stabilise moving knees at near-extension and terrain edges. Added actual
shipped-GLB gait regressions to `make check`. Awaiting owner's visual
feedback on this revision; use the front preview to compare the blade.

The owner's second feedback exposed constant-track IK accumulation on
slopes; this is now fixed by restoring the mixer pose before each update.
The knee plane stays continuous near a zero terrain correction. The sword
guard is now in front, wrist almost straight. Awaiting artistic feedback
on this revision; earlier flat-only checks missed the runtime fault.

Implemented the requested sword guard and game selection; awaiting
owner's artistic feedback. Rebuild with `make goblin-model`, preview with
`make goblin-preview`. Walk/run now bake the shared lower-body gait with an armed upper body; other goblin
combat clips were not requested. The global `make models` still needs host
NumPy (missing in this session); the goblin target works entirely in Docker.

State on **2026-11-20**, after the `v0.3.0` milestone and the wizard
character (validated by the owner).

## In progress: characters in combat (2026-11-20)

- Done: one reference skeleton for every human (Mixamo names, T-pose;
  `tooling/blender/humanoid.py`), shared animation library played as it
  is, weapons on sockets, combat clips keyed by script and solved per
  frame with joint limits (`pose_solver.py`, `combat_clips.py`), action
  bar. The owner validated the preview video of the clips.
- To do: polish the poses `make clip-check` still reports (weapon on the
  ground in the defeats, hip and ankle in the fall, the slash's middle
  frames, the elbow near the belly at the sword's grab); owner's check of
  the clips in the game on both characters.
- Decided by the owner: always rig in Mixamo; joint limits at authoring
  time; as little live recomputation as possible in the game (feet on the
  ground excepted); runtime joint limits only later, for procedural
  layers.

## Next topic (owner, 2026-11-20)

- **Map archetypes** (milestone `v0.4.0`): add a few new kinds of
  generated battle maps next to `river`. Wait for the owner's brief before
  starting.

## Later topics announced

- **Buildings and other set pieces** on top of the structures system
  (ADR-007, [Structures](../wiki/Structures.md)): add kinds and meshers,
  reuse the primitives (`render/geometry/primitives.ts`), keep meshes
  closed (cut section).
- **Gameplay objects** (furniture, spell effects, props): implement
  `CutSupported` (ADR-011): never sliced, hidden whole when their support
  is cut.
- **Several characters** (only one today).

## Deferred by the owner ("pour plus tard"), do not start unasked

- Several wind intensities for foliage and grass.
- GPU optimisation beyond the direct-to-canvas output (ADR-009); measure
  with the probes (keys `1` to `6`) on a real GPU, in WebGPU.
- More character animations (slopes and stairs, jump): add them to the
  shared animation library; alternative: planned footsteps on top of the
  foot IK. Unused library clips: cast a spell, fall, defeat, stairs.

## Settled decisions (do not reopen)

- Character scale: 1.6 units tall on 1-unit cells (1 cell = 5 ft); kept
  because it reads better than a realistic 1.2.
- Structures are never rebuilt live when the voxels around them are
  edited: no live rebuild is planned.
- A lake running from edge to edge gets no crossing: accepted.

## Known limits

- Windows and macOS builds are unsigned (SmartScreen, Gatekeeper warn).
