import { describe, expect, it } from 'vitest'
import { Material } from '../materials'
import type { Stand } from '../navigation/walkArea'
import { packVoxel } from '../voxel'
import { VoxelMap } from '../voxelMap'
import { EYE_LEVEL, blocksSight, sightLine } from './lineOfSight'

const STONE = packVoxel(Material.STONE)

/** Flat 12 x 12 floor at level 0; `columns` are raised to the given top level. */
function terrain(columns: readonly { x: number; z: number; top: number }[] = []): VoxelMap {
  const map = new VoxelMap()
  for (let z = 0; z < 12; z++) for (let x = 0; x < 12; x++) map.set(x, 0, z, STONE)
  for (const c of columns) for (let y = 1; y <= c.top; y++) map.set(c.x, y, c.z, STONE)
  return map
}

const at = (x: number, z: number, y = 0): Stand => ({ x, y, z })

describe('blocksSight', () => {
  it('stops on anything but air and water', () => {
    const map = terrain()
    map.set(1, 1, 1, packVoxel(Material.WATER))
    map.set(2, 1, 1, packVoxel(Material.LEAVES))
    expect(blocksSight(map, 0, 0, 0)).toBe(true)
    expect(blocksSight(map, 0, 1, 0)).toBe(false)
    expect(blocksSight(map, 1, 1, 1)).toBe(false)
    expect(blocksSight(map, 2, 1, 1)).toBe(true)
  })
})

describe('sightLine', () => {
  it('crosses the voxels between two characters on flat ground, at eye height', () => {
    const line = sightLine(terrain(), at(1, 5), at(5, 5))
    expect(line.clear).toBe(true)
    expect(line.voxels).toEqual([2, 3, 4].map((x) => ({ x, y: EYE_LEVEL, z: 5 })))
  })

  it('has nothing between neighbours, nor from a stand to itself', () => {
    expect(sightLine(terrain(), at(1, 5), at(2, 6))).toEqual({ clear: true, voxels: [] })
    expect(sightLine(terrain(), at(1, 5), at(1, 5))).toEqual({ clear: true, voxels: [] })
  })

  it('passes over a wall 1 cell high and stops on one 2 cells high', () => {
    expect(sightLine(terrain([{ x: 3, z: 5, top: 2 }]), at(1, 5), at(5, 5)).clear).toBe(true)
    const hidden = sightLine(terrain([{ x: 3, z: 5, top: 4 }]), at(1, 5), at(5, 5))
    expect(hidden.clear).toBe(false)
    expect(hidden.voxels).toEqual([{ x: 2, y: EYE_LEVEL, z: 5 }])
  })

  it('is the same both ways', () => {
    const map = terrain([
      { x: 3, z: 4, top: 4 },
      { x: 6, z: 7, top: 6 },
    ])
    for (const [a, b] of [
      [at(1, 5), at(7, 2)],
      [at(0, 0), at(9, 11)],
      [at(2, 2), at(8, 8)],
      [at(6, 7, 6), at(0, 3)],
    ] as const) {
      expect(sightLine(map, a, b).clear).toBe(sightLine(map, b, a).clear)
    }
  })

  it('sees down from the edge of a cliff, not from further back', () => {
    // A plateau 3 cells high over x 0 to 3.
    const plateau = [0, 1, 2, 3].flatMap((x) =>
      Array.from({ length: 12 }, (_, z) => ({ x, z, top: 6 })),
    )
    const map = terrain(plateau)
    expect(sightLine(map, at(3, 5, 6), at(5, 5)).clear).toBe(true)
    expect(sightLine(map, at(0, 5, 6), at(5, 5)).clear).toBe(false)
  })

  it('goes through a diagonal gap unless both corners are walls', () => {
    const one = terrain([{ x: 3, z: 2, top: 4 }])
    expect(sightLine(one, at(1, 1), at(4, 4)).clear).toBe(true)
    const both = terrain([
      { x: 3, z: 2, top: 4 },
      { x: 2, z: 3, top: 4 },
    ])
    expect(sightLine(both, at(1, 1), at(4, 4)).clear).toBe(false)
  })
})
