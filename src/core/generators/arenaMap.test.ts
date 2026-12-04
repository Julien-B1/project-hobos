import { describe, expect, it } from 'vitest'
import { Material } from '../materials'
import { AIR, materialOf } from '../voxel'
import { ARENA_SIZE, createArenaMap } from './arenaMap'

describe('createArenaMap', () => {
  it('is a 16 x 16 floor of grass only', () => {
    const map = createArenaMap()
    expect(ARENA_SIZE).toBe(16)
    for (let z = 0; z < ARENA_SIZE; z++) {
      for (let x = 0; x < ARENA_SIZE; x++) {
        expect(materialOf(map.get(x, 0, z))).toBe(Material.GRASS)
        expect(map.get(x, 1, z)).toBe(AIR)
      }
    }
    expect(map.get(ARENA_SIZE, 0, 0)).toBe(AIR)
    expect(map.get(0, 0, -1)).toBe(AIR)
  })

  it('rejects invalid sizes', () => {
    expect(() => createArenaMap(0)).toThrow(RangeError)
    expect(() => createArenaMap(2.5)).toThrow(RangeError)
  })
})
