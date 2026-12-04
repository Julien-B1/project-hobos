/**
 * Line of sight between two standing characters, through the voxels.
 *
 * Layer: core (pure TypeScript, unit-tested).
 *
 * The line joins the centre of the voxel at eye height of one character
 * to the same voxel of the other ({@link EYE_LEVEL} levels above the
 * surface voxel under the feet), so it is symmetric: who sees is seen.
 * Every voxel the line goes through is visited, in order (a 3D grid
 * walk); the first one that {@link blocksSight} stops it.
 *
 * Voxels are 1 cell wide and half a cell tall: a wall 1 cell high (2
 * levels) is under the line of two characters on flat ground, a wall 2
 * cells high hides them from each other.
 *
 * When the line passes exactly through an edge shared by voxels (a pure
 * diagonal), it goes on unless the two voxels on either side of that edge
 * both block: no shot through the corner where two walls touch.
 *
 * Rules: wiki page _Gameplay_ (map rules).
 */
import type { VoxelCoord } from '../coords'
import { Material } from '../materials'
import type { Stand } from '../navigation/walkArea'
import { isAir, materialOf } from '../voxel'
import type { VoxelMap } from '../voxelMap'

/**
 * Level of the eyes above the surface voxel of a stand: the line of sight
 * starts in voxel `y + EYE_LEVEL` (1 to 1.5 world units above the feet).
 */
export const EYE_LEVEL = 3

/** Result of {@link sightLine}. */
export interface SightLine {
  /** False when terrain stops the line. */
  readonly clear: boolean
  /**
   * Voxels crossed between the two ends (both excluded), from `from` to
   * `to`; up to the blocking voxel (excluded) when not clear.
   */
  readonly voxels: readonly VoxelCoord[]
}

/**
 * True when the voxel at (x, y, z) stops a line of sight: anything but
 * air and water. Foliage blocks too.
 */
export function blocksSight(map: VoxelMap, x: number, y: number, z: number): boolean {
  const voxel = map.get(x, y, z)
  return !isAir(voxel) && materialOf(voxel) !== Material.WATER
}

/**
 * Trace the line of sight between the characters standing on `from` and
 * `to` (see the module comment). The characters themselves are not
 * looked at: compare `voxels` with where the others stand.
 */
export function sightLine(map: VoxelMap, from: Stand, to: Stand): SightLine {
  const at = [from.x, from.y + EYE_LEVEL, from.z]
  const end = [to.x, to.y + EYE_LEVEL, to.z]
  const sign = [0, 1, 2].map((i) => Math.sign((end[i] ?? 0) - (at[i] ?? 0)))
  const span = [0, 1, 2].map((i) => Math.abs((end[i] ?? 0) - (at[i] ?? 0)))
  // The line leaves a voxel centre: along axis i it crosses voxel sides at
  // t = (2k + 1) / (2 span[i]), k = 0, 1... To compare the axes exactly,
  // each t is multiplied by 2 x the product of the three spans (1 for an
  // axis the line does not move along): integers only.
  const weight = [0, 1, 2].map((i) =>
    [0, 1, 2].reduce((w, j) => (j === i ? w : w * Math.max(1, span[j] ?? 0)), 1),
  )
  const next = [0, 1, 2].map((i) => ((span[i] ?? 0) === 0 ? Infinity : (weight[i] ?? 1)))
  const blocks = (p: readonly number[]): boolean =>
    blocksSight(map, p[0] ?? 0, p[1] ?? 0, p[2] ?? 0)

  const voxels: VoxelCoord[] = []
  for (;;) {
    const soonest = Math.min(...next)
    if (soonest === Infinity) break
    const stepping = [0, 1, 2].filter((i) => next[i] === soonest)
    // Through an edge: blocked when both voxels beside it block.
    for (const a of stepping) {
      for (const b of stepping) {
        if (a >= b) continue
        const besideA = at.map((v, i) => (i === a ? v + (sign[i] ?? 0) : v))
        const besideB = at.map((v, i) => (i === b ? v + (sign[i] ?? 0) : v))
        if (blocks(besideA) && blocks(besideB)) return { clear: false, voxels }
      }
    }
    for (const i of stepping) {
      at[i] = (at[i] ?? 0) + (sign[i] ?? 0)
      next[i] = at[i] === end[i] ? Infinity : (next[i] ?? 0) + 2 * (weight[i] ?? 1)
    }
    if (at.every((v, i) => v === end[i])) break
    if (blocks(at)) return { clear: false, voxels }
    voxels.push({ x: at[0] ?? 0, y: at[1] ?? 0, z: at[2] ?? 0 })
  }
  return { clear: true, voxels }
}
