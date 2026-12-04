import { describe, expect, it } from 'vitest'
import { Material } from '../materials'
import type { Stand } from '../navigation/walkArea'
import { WalkArea } from '../navigation/walkArea'
import { packVoxel } from '../voxel'
import { VoxelMap } from '../voxelMap'
import type { Character, Faction } from './character'
import { createCharacter } from './character'
import type { Combat } from './combat'
import { isAdjacent, startCombat } from './combat'
import { planEnemyTurn } from './enemyAi'
import { createRng } from './rng'

function area(): WalkArea {
  const map = new VoxelMap()
  for (let z = 0; z < 16; z++) {
    for (let x = 0; x < 16; x++) map.set(x, 0, z, packVoxel(Material.GRASS))
  }
  return new WalkArea(map)
}

const at = (x: number, z: number): Stand => ({ x, y: 0, z })

function character(id: string, faction: Faction, agi: number): Character {
  return createCharacter({
    id,
    name: id,
    classId: 'test',
    faction,
    level: 1,
    // A huge agility gap fixes the initiative order whatever the rolls.
    attributes: { str: 1, agi, con: 0, spi: 0 },
    weapon: null,
    armor: null,
    abilities: [],
  })
}

/** A goblin acting first, and party members where asked. */
function fight(goblinAt: Stand, ...party: Stand[]): Combat {
  return startCombat(area(), createRng(1), [
    { character: character('goblin', 'enemy', 100), position: goblinAt },
    ...party.map((position, i) => ({ character: character(`hero${i}`, 'party', 0), position })),
  ])
}

describe('planEnemyTurn', () => {
  it('attacks an adjacent opponent without moving', () => {
    const combat = fight(at(5, 5), at(6, 6))
    expect(planEnemyTurn(combat)).toEqual({ moveTo: null, attack: combat.order[1] })
  })

  it('prefers the weakest adjacent opponent', () => {
    const combat = fight(at(5, 5), at(6, 5), at(4, 5))
    const weak = combat.order.find((c) => c.character.id === 'hero1')
    if (!weak) throw new Error('no hero1')
    weak.character.hp = 1
    expect(planEnemyTurn(combat).attack).toBe(weak)
  })

  it('walks next to an opponent in range and attacks it', () => {
    const combat = fight(at(2, 5), at(7, 5))
    const plan = planEnemyTurn(combat)
    expect(plan.attack).toBe(combat.order[1])
    expect(plan.moveTo).not.toBeNull()
    // The shortest way: 4 steps to the nearest adjacent cell.
    expect(plan.moveTo?.x).toBe(6)
    if (plan.moveTo) expect(isAdjacent(plan.moveTo, at(7, 5))).toBe(true)
  })

  it('comes as close as it can to an opponent out of range', () => {
    const combat = fight(at(0, 5), at(12, 5))
    const plan = planEnemyTurn(combat)
    expect(plan.attack).toBeNull()
    expect(plan.moveTo?.x).toBe(5)
  })

  it('does nothing without a standing opponent', () => {
    const combat = fight(at(5, 5), at(6, 5))
    const hero = combat.order[1]
    if (!hero) throw new Error('no hero')
    hero.character.hp = 0
    expect(planEnemyTurn(combat)).toEqual({ moveTo: null, attack: null })
  })
})
