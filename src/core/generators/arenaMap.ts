/**
 * Arena map: a flat square of grass, the ground of the combat prototype
 * (`?map=arena`).
 *
 * Layer: core (pure TypeScript).
 */
import { Material } from '../materials'
import { packVoxel } from '../voxel'
import { VoxelMap } from '../voxelMap'

/** Edge length of the arena, in cells. */
export const ARENA_SIZE = 16

/**
 * Build a `size` x `size` floor of grass, one voxel thick, at voxel level
 * 0. Cells cover [0, size) x [0, size).
 *
 * @throws RangeError when the size is not a positive integer.
 */
export function createArenaMap(size = ARENA_SIZE): VoxelMap {
  if (!Number.isInteger(size) || size <= 0) throw new RangeError(`Invalid arena size ${size}`)
  const map = new VoxelMap()
  const grass = packVoxel(Material.GRASS)
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) map.set(x, 0, z, grass)
  }
  return map
}
