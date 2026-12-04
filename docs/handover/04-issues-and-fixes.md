# 4. Problems met and how they were solved

## Kimodo animation library (2026-11-29)

- Kimodo's SOMA "LeftLeg" is the thigh and its first finger joint is the
  metacarpal: SOMA joints are renamed to reference names explicitly
  (`kimodo_clips.SOMA`), the rest renamed out of the way, never matched
  by their short names.
- In-place one-shots drifted (a dodge ended a metre back): ramping the
  drift away would slide the feet. Kimodo constraints now pin the end:
  root back on the origin (`root2d`), then the whole idle pose at both
  ends (`fullbody`), which also removed clips starting mid-action.
- Picking the least-jerk sample chose samples that barely move (a get up
  lying still, spells without gesture). Keep the samples that move at
  least 75 % as much as the liveliest, then the one without snaps.
- gltfpack resampled the 24 fps library on its 30 Hz grid and missed the
  cycles' last frame (loop seam): the library is packed with `-af 24`.
  gltfpack also quantises quaternions: normalise before comparing them.
- Loops are cut on lengths that are whole frames at both 30 and 24 fps
  (multiples of 5 frames at 30 fps), so the seam survives resampling.

## Goblin combat idle (2026-11-22)

- Remaining moving-knee instability: near-full extension makes the bend
  plane inferred from joint positions unreliable. Use a bind-frame hinge
  carried by the animated thigh, shared by the terrain correction.
- Terrain edges and a second toe-clearance solve could snap the knee.
  Predict toe clearance first, solve once, bound height/rotation correction
  rates and cap procedural fold/reach. Raised feet no longer add the full
  terrain height above their existing swing arc; contact weight is [0, 1].
- The previous forward-leaning blade did not match the owner's intent.
  Use the green annotated tierce direction: upward and towards the centre
  from the right hand. Validate in Blender and in shipped-asset tests.

- Leg kicks persisted on slopes: the previous flat-ground checks missed
  that Three.js `PropertyMixer.apply` skips unchanged values. IK edits on
  constant bone tracks accumulated. Cache the animation rotations before
  procedural layers and restore them before the next mixer update.
- Tiny non-zero terrain offsets changed the knee plane abruptly because
  of a fixed forward bias. Preserve the authored plane; use a forward
  fallback only when the animated leg is straight.
- Sword wrist bent outward: lower/centre the grip in front of the body,
  prefer a straight wrist when choosing the fixed elbow swivel, and check
  wrist bend at bake time (limit 12 degrees).

- Idle right arm snapped when the elbow search moved by its two-degree
  grid step: keep a fixed swivel relative to the smoothly varying pole.
- Left knee snapped when flat-ground IK solved an already planted pose:
  skip identity solves and relaxed stance locking for armed combat idle.
- Sword crossed the body/head during the unarmed run swing: bake native
  armed walk/run with the shared gait and guard on the trunk and right arm.

- Long palms put the human grip too near the wrist: authored a custom
  socket and preserve model sockets when loading the library.
- The old model pipeline strips clips: a dedicated goblin build keeps
  its native guard; the runtime plays it without scaling translations.
- Host NumPy is absent, stopping the global texture step. The goblin's
  dedicated build keeps its original base colour texture and runs entirely
  in Docker, with no new tools installed.

Each entry: symptom, root cause, fix, and where the fix lives.

## Environment

| Symptom                                                             | Root cause                                                                                           | Fix                                                                                                                                                            |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container could not write the bind mount (`Permission denied`).     | Docker runs **rootless** on the owner's machine: container uid 1000 maps to an unprivileged sub-uid. | Makefile detects rootless Docker and runs the container as `0:0` (mapped to the host user). See [Development-Environment](../wiki/Development-Environment.md). |
| pnpm downloaded its binary on every run.                            | pnpm 12 fetches a native binary lazily.                                                              | Warm it at image build time (`docker/Dockerfile.dev`).                                                                                                         |
| `pnpm install` refused `eslint-plugin-jsdoc@65.5.0`.                | pnpm `minimumReleaseAge` (package published less than a day earlier).                                | Pinned `^65.4.0`, regenerated the lockfile.                                                                                                                    |
| `typescript-eslint` incompatible with TypeScript 7.                 | Peer range `<6.1.0`.                                                                                 | TypeScript pinned to `~6.0.3`.                                                                                                                                 |
| `git commit` failed (no identity); `AGENTS.md`/`CLAUDE.md` ignored. | No global git identity; global gitignore ignores agent files.                                        | Local identity `Kratos`; `!AGENTS.md`, `!CLAUDE.md` in the repo `.gitignore`.                                                                                  |
| `make wiki-publish` failed.                                         | Temporary wiki clone had no git identity.                                                            | Script reuses the repository identity (`c1c7b5c`).                                                                                                             |
| Private repo could not have a wiki.                                 | GitHub free plan.                                                                                    | Owner made the repo public; branch model `master` (README) / `dev` (work).                                                                                     |

## Terrain look

| Symptom                                                                                              | Root cause                                                                                                                                                                                                                                   | Fix                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Saw-teeth on diagonal slopes, checkerboard of cubes.                                                 | One shape per voxel rises one level per cell, along one axis only; noisy heights quantised.                                                                                                                                                  | `CORNERS` wedges, blurred height field (`0220863`), step limit (`5bcaf4d`). Still blocky: led to a rendering change.                                           |
| Smooth (surface-nets) terrain judged hideous: blobby, merged tree canopies, magenta/black artefacts. | Technique not suited to the HD-2D look; leaves treated as terrain; vertices without material.                                                                                                                                                | Replaced by the **faceted low-poly** terrain (ADR-005, `8d7723a`): corner heights averaged over _connected_ runs (`core/terrainSurface.ts`).                   |
| Blue ponds and chaotic triangles on banks; then blue slits everywhere after pinning shores.          | Wall strips between a run and its neighbour were paired at both edge ends; when the two tops crossed along the edge, the strip closed at the wrong place, leaving slits through which water showed. Shore pinning multiplied such crossings. | `uncoveredStrips()` splits each edge at boundary crossings: exact walls (`003a308`). T-junction tolerant watertightness test (`render/meshing/watertight.ts`). |
| Winding blue channels inland.                                                                        | Cliff terraces snapped plateaus below the water level; water filled them along contour lines.                                                                                                                                                | Terraces counted from 2 levels above water; regression test on 3 seeds (`b7937ce`).                                                                            |
| Saw-tooth shorelines.                                                                                | Water drawn as blocks: shore follows the cell grid.                                                                                                                                                                                          | Water as a flat plane drawn by `TerrainMesher`; beds blend with banks, so the shoreline is where facets cross the plane (`b7937ce`).                           |

## Rendering performance and process

| Symptom                                   | Root cause                                                                                        | Fix                                                                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| GPU saturated ("ça crame mon GPU").       | First TSL terrain shader evaluated ~40 3D noise functions per pixel plus a derivative-based bump. | Precomputed 256 x 256 tileable noise texture, 2 fetches per pixel, no bump (`de78de4`).                           |
| Owner angry about Playwright screenshots. | Agent added a headless browser to the image and ran heavy diagnostics without being asked.        | Removed entirely; rule: ask before any heavy tooling or costly diagnostic, ask the owner for screenshots instead. |

## Lessons

- The owner validates visually: when a fix is uncertain, ask for a
  screenshot (with the URL including `seed`) rather than guessing.
- Fix root causes found by targeted tests (e.g. the slit bug), not symptoms
  (shore pinning hid nothing and made it worse).
- Performance first for anything that runs per pixel.

## Battle maps, cut, structures (later session)

| Symptom                                                              | Root cause                                                                                                   | Fix                                                                                                                                                              |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Textures mixed at random on crags.                                   | Projection plane and slope rule read from each displaced facet.                                              | Both carried per vertex from the undisplaced face (`PROJECTION_CHANNEL`, `UP_CHANNEL`).                                                                          |
| Things seen through the cut section; triangles of terrain inside it. | Back-face section at the faces' real depth; T-junction cracks in the displaced mesh broke the stencil count. | Stencil capping with a plane (ADR-008); displacement linear per Freudenthal tetrahedron, faces cut by the same planes (watertight), checked by `unmatchedEdges`. |
| 11 ms per frame on an RTX 5080 whatever the scene.                   | Half-float multisampled target and full-screen output pass of `WebGPURenderer`.                              | Tone mapping and sRGB in the materials, direct to canvas (ADR-009).                                                                                              |
| WebGPU unavailable over Tailscale.                                   | Not a secure context (HTTP on a non-localhost name).                                                         | Chrome flag "insecure origin treated as secure", an SSH tunnel to localhost, or `tailscale serve` HTTPS.                                                         |
| Lit strip between an object's foot and its shadow.                   | Three casts shadows from back faces by default for front-sided materials.                                    | `shadowSide = FrontSide` on blocks and props.                                                                                                                    |
| Reeds through bridge decks.                                          | Decoration only checked the voxel right above its cell.                                                      | Headroom over the cell and its neighbours, and nothing inside a structure's bounds.                                                                              |
| Bridge decks buried in one bank and floating over the other.         | Deck flush with the lower bank.                                                                              | Deck level meeting both banks (shortest span), canyon decks at the plateau, ends stopped against a higher bank.                                                  |
| `pnpm add` failed with permission denied.                            | Rootless Docker: the container must run as 0:0 (the Makefile does it; a bare `docker compose run` does not). | Run with `CONTAINER_UID=0 CONTAINER_GID=0` (or through `make`); reuse the store at `node_modules/.pnpm-store`.                                                   |

## Character, distribution, deployment (2026-11-20)

| Symptom                                                     | Root cause                                                                                        | Fix                                                                                  |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `make release` failed: "file command is missing".           | appimagetool calls `file`.                                                                        | `file` package in the dev image.                                                     |
| Dark triangles on steep banks, taken for a shadow bug.      | Weak crags shaded with the flat normal of the undisplaced triangle.                               | Crag pieces keep the face's smooth normal, mixed with the facet normal by amplitude. |
| Some river seeds had no crossing.                           | The best site was a one-row islet and placement gave up.                                          | `placeCrossing` tries the next sites by score.                                       |
| Late night to morning went backwards through the whole day. | Linear blend between preset indices.                                                              | `timePath`: the shorter way round, through the presets on the way.                   |
| Production pages answered 206 Partial Content.              | Caddy 2.10.2 bug with precompressed files.                                                        | nginx (Alpine, Brotli module) instead.                                               |
| No water on Firefox WebGPU.                                 | Naga rejects a built-in whose arguments are all abstract literals (`smoothstep(0.12, 0.3, 1.0)`). | Constant resolved on the CPU (`applyGrid` takes a number).                           |

## Characters (2026-11-20, later)

| Symptom                                                        | Root cause                                                                                 | Fix                                                                             |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Skirt panels glued to one thigh each.                          | Tripo's auto-weights.                                                                      | Spring bone chains (Blender script) and run-time simulation with leg colliders. |
| Runners float above the ground.                                | Tripo's run clip: lowest foot never below 9 cm.                                            | Clips lowered at bake time by the gap to the rest foot height.                  |
| Fighter's arms crossed behind the back with the library clips. | Fighter rest pose is an A-pose, the library's a T-pose: turns applied from the wrong rest. | Rest bones aligned to the library's directions before retargeting.              |
| Headless screenshots too slow to follow a walk.                | Software WebGL (SwiftShader).                                                              | Check single frames; motion is checked by the owner.                            |
