/**
 * Arena map: the ground of the combat prototype (`?map=arena`). A square
 * of grass with what the map rules of a combat need to be seen: a wall
 * that hides, and a hill to shoot from.
 *
 * Layer: core (pure TypeScript).
 */
import { Material } from '../materials'
import { packVoxel } from '../voxel'
import { VoxelMap } from '../voxelMap'

/** Edge length of the arena, in cells. */
export const ARENA_SIZE = 16

/** An inclusive range of cells. */
interface Span {
  readonly min: number
  readonly max: number
}

/** A raised rectangle of the arena. */
interface Block {
  readonly x: Span
  readonly z: Span
  /** Level of its top voxel (the floor's is 0). */
  readonly height: number
}

/**
 * Where things are on the arena (cells; heights in voxel levels above the
 * floor, whose surface voxel is at level 0).
 *
 * - `wall`: dressed stone, 2 cells high. It cuts the line of sight and
 *   cannot be climbed.
 * - `hill`: two terraces of 1 cell each, both climbable. From its top a
 *   character is 2 cells above the floor.
 */
export const ARENA_LAYOUT: {
  readonly wall: Block
  readonly hill: { readonly foot: Block; readonly top: Block }
} = {
  wall: { x: { min: 8, max: 8 }, z: { min: 4, max: 7 }, height: 4 },
  hill: {
    foot: { x: { min: 2, max: 6 }, z: { min: 10, max: 14 }, height: 2 },
    top: { x: { min: 3, max: 5 }, z: { min: 11, max: 13 }, height: 4 },
  },
}

const inside = (x: number, z: number, area: Block): boolean =>
  x >= area.x.min && x <= area.x.max && z >= area.z.min && z <= area.z.max

/**
 * Build the arena: a floor of grass one voxel thick at level 0, covering
 * [0, {@link ARENA_SIZE}) on both axes, with the wall and the hill of
 * {@link ARENA_LAYOUT} on it.
 */
export function createArenaMap(): VoxelMap {
  const map = new VoxelMap()
  const grass = packVoxel(Material.GRASS)
  const dirt = packVoxel(Material.DIRT)
  const brick = packVoxel(Material.STONE_BRICK)
  const { wall, hill } = ARENA_LAYOUT
  for (let z = 0; z < ARENA_SIZE; z++) {
    for (let x = 0; x < ARENA_SIZE; x++) {
      const top = inside(x, z, hill.top)
        ? hill.top.height
        : inside(x, z, hill.foot)
          ? hill.foot.height
          : 0
      for (let y = 0; y < top; y++) map.set(x, y, z, dirt)
      map.set(x, top, z, grass)
      if (inside(x, z, wall)) {
        for (let y = 1; y <= wall.height; y++) map.set(x, y, z, brick)
      }
    }
  }
  return map
}
