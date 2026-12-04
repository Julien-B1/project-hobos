import { describe, expect, it } from 'vitest'
import { Material } from '../materials'
import { WalkArea } from '../navigation/walkArea'
import { AIR, materialOf } from '../voxel'
import { ARENA_LAYOUT, ARENA_SIZE, createArenaMap } from './arenaMap'

describe('createArenaMap', () => {
  const map = createArenaMap()

  it('is a 16 x 16 floor of grass', () => {
    expect(ARENA_SIZE).toBe(16)
    expect(materialOf(map.get(0, 0, 0))).toBe(Material.GRASS)
    expect(map.get(0, 1, 0)).toBe(AIR)
    expect(materialOf(map.get(15, 0, 15))).toBe(Material.GRASS)
    expect(map.get(ARENA_SIZE, 0, 0)).toBe(AIR)
    expect(map.get(0, 0, -1)).toBe(AIR)
  })

  it('has a wall of dressed stone 2 cells high', () => {
    const { wall } = ARENA_LAYOUT
    for (let z = wall.z.min; z <= wall.z.max; z++) {
      expect(materialOf(map.get(wall.x.min, wall.height, z))).toBe(Material.STONE_BRICK)
      expect(map.get(wall.x.min, wall.height + 1, z)).toBe(AIR)
    }
    expect(map.get(wall.x.min, 1, wall.z.max + 1)).toBe(AIR)
  })

  it('has a hill that can be walked up from the floor to its top', () => {
    const { hill } = ARENA_LAYOUT
    const area = new WalkArea(map)
    const top = { x: hill.top.x.min + 1, y: hill.top.height, z: hill.top.z.min + 1 }
    expect(materialOf(map.get(top.x, top.y, top.z))).toBe(Material.GRASS)
    expect(area.findPath({ x: 0, y: 0, z: 0 }, top)).not.toBeNull()
    // The wall cannot be climbed.
    const onWall = { x: ARENA_LAYOUT.wall.x.min, y: ARENA_LAYOUT.wall.height, z: 5 }
    expect(area.findPath({ x: 0, y: 0, z: 0 }, onWall)).toBeNull()
  })
})
