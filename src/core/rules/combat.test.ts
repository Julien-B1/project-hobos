import { describe, expect, it } from 'vitest'
import { Material } from '../materials'
import type { Stand } from '../navigation/walkArea'
import { WalkArea, standKey } from '../navigation/walkArea'
import { packVoxel } from '../voxel'
import { VoxelMap } from '../voxelMap'
import type { ActiveAbility } from './ability'
import { basicAttack } from './ability'
import type { Attributes, Character, Faction, Weapon } from './character'
import { UNARMED, createCharacter } from './character'
import type { Combat, Combatant } from './combat'
import {
  CombatError,
  abilityTargets,
  aim,
  canDisengage,
  canHelp,
  combatOutcome,
  currentCombatant,
  defend,
  disengage,
  endTurn,
  help,
  isAdjacent,
  move,
  reachable,
  reachableBy,
  recoverAfterVictory,
  startCombat,
  useAbility,
} from './combat'
import type { Rng } from './rng'

const GRASS = packVoxel(Material.GRASS)
const FLOOR = 2

/** Flat 12 x 12 grass floor; `raise` lifts some columns by the given levels. */
function area(raise: readonly { x: number; z: number; levels: number }[] = []): WalkArea {
  const map = new VoxelMap()
  for (let z = 0; z < 12; z++) {
    for (let x = 0; x < 12; x++) {
      const extra = raise.find((r) => r.x === x && r.z === z)?.levels ?? 0
      for (let y = 0; y <= FLOOR + extra; y++) map.set(x, y, z, GRASS)
    }
  }
  return new WalkArea(map)
}

const at = (x: number, z: number, y = FLOOR): Stand => ({ x, y, z })

/** A generator whose `int` returns the given values in order. */
function scripted(...values: number[]): Rng & { left(): number } {
  let i = 0
  return {
    next: () => 0,
    int: () => {
      const v = values[i++]
      if (v === undefined) throw new Error('Scripted rng exhausted')
      return v
    },
    pick: (items) => items[0] as never,
    state: () => 0,
    left: () => values.length - i,
  }
}

const BOW: Weapon = { name: 'Bow', damage: { count: 1, sides: 6 }, attribute: 'agi', range: 6 }

function character(
  id: string,
  faction: Faction,
  attributes: Partial<Attributes> = {},
  weapon: Weapon | null = null,
): Character {
  return createCharacter({
    id,
    name: id,
    classId: 'test',
    faction,
    level: 1,
    attributes: { str: 0, agi: 0, con: 0, spi: 0, ...attributes },
    weapon,
    armor: null,
    abilities: [],
  })
}

/** Hero: 8 hp, +4 to hit in melee, defense 11. */
const hero = (id = 'hero'): Character => character(id, 'party', { str: 3, agi: 1, con: 2 })
/** Goblin: 6 hp, +2 to hit in melee (1d4+1), defense 11. */
const goblin = (id = 'goblin'): Character => character(id, 'enemy', { str: 1, agi: 1 })

/** Hero at (5, 5) acting first, goblin where asked; `rolls` follow the two initiative rolls. */
function duel(goblinAt: Stand, ...rolls: number[]): Combat {
  return startCombat(area(), scripted(15, 5, ...rolls), [
    { character: hero(), position: at(5, 5) },
    { character: goblin(), position: goblinAt },
  ])
}

const PUNCH = basicAttack(UNARMED)

/** Character at index `i` of the initiative order. */
function nth(combat: Combat, i: number): Combatant {
  const c = combat.order[i]
  if (!c) throw new Error(`No combatant ${i}`)
  return c
}

describe('startCombat', () => {
  it('orders by initiative, then agility, then entry order', () => {
    const combat = startCombat(area(), scripted(10, 10, 9, 18), [
      { character: character('slow', 'party', { agi: 0 }), position: at(0, 0) },
      { character: character('quick', 'party', { agi: 0 }), position: at(1, 0) },
      { character: character('agile', 'enemy', { agi: 1 }), position: at(2, 0) },
      { character: character('first', 'enemy'), position: at(3, 0) },
    ])
    // agile rolled 9 + 1 = 10 and wins the tie with its agility.
    expect(combat.order.map((c) => c.character.id)).toEqual(['first', 'agile', 'slow', 'quick'])
    expect(currentCombatant(combat).character.id).toBe('first')
    expect(combat.round).toBe(1)
  })

  it('rejects shared stands and ids', () => {
    const entries = [
      { character: hero(), position: at(1, 1) },
      { character: goblin(), position: at(1, 1) },
    ]
    expect(() => startCombat(area(), scripted(1, 1), entries)).toThrow(CombatError)
    expect(() =>
      startCombat(area(), scripted(1, 1), [
        { character: hero('same'), position: at(1, 1) },
        { character: hero('same'), position: at(2, 1) },
      ]),
    ).toThrow(CombatError)
  })
})

describe('isAdjacent', () => {
  it('covers the 8 neighbours within the climbable height', () => {
    expect(isAdjacent(at(5, 5), at(6, 6))).toBe(true)
    expect(isAdjacent(at(5, 5), at(6, 5, FLOOR + 2))).toBe(true)
    expect(isAdjacent(at(5, 5), at(6, 5, FLOOR + 3))).toBe(false)
    expect(isAdjacent(at(5, 5), at(7, 5))).toBe(false)
    expect(isAdjacent(at(5, 5), at(5, 5))).toBe(false)
  })
})

describe('reachable', () => {
  it('goes 5 steps, diagonals costing 1', () => {
    const options = reachable(duel(at(0, 11)))
    expect(options.has(standKey(at(10, 10)))).toBe(true)
    expect(options.has(standKey(at(10, 5)))).toBe(true)
    expect(options.has(standKey(at(11, 5)))).toBe(false)
    expect(options.has(standKey(at(5, 5)))).toBe(false)
    expect(options.get(standKey(at(8, 5)))?.path).toHaveLength(4)
  })

  it('does not climb more than the walk area allows', () => {
    const combat = startCombat(area([{ x: 6, z: 5, levels: 3 }]), scripted(15, 5), [
      { character: hero(), position: at(5, 5) },
      { character: goblin(), position: at(0, 11) },
    ])
    expect(reachable(combat).has(standKey(at(6, 5, FLOOR + 3)))).toBe(false)
  })

  it('goes through allies but never ends on a character', () => {
    // A corridor one cell wide: columns z != 5 are raised out of reach.
    const walls = []
    for (let x = 0; x < 12; x++) {
      for (let z = 0; z < 12; z++) if (z !== 5) walls.push({ x, z, levels: 6 })
    }
    const corridor = area(walls)
    const withAlly = startCombat(corridor, scripted(15, 5, 1), [
      { character: hero(), position: at(5, 5) },
      { character: hero('friend'), position: at(6, 5) },
      { character: goblin(), position: at(0, 5) },
    ])
    expect(reachable(withAlly).has(standKey(at(6, 5)))).toBe(false)
    expect(reachable(withAlly).has(standKey(at(7, 5)))).toBe(true)

    const withEnemy = startCombat(corridor, scripted(15, 5), [
      { character: hero(), position: at(5, 5) },
      { character: goblin(), position: at(6, 5) },
    ])
    expect(reachable(withEnemy).has(standKey(at(7, 5)))).toBe(false)
  })

  it('prefers a path that provokes no attack of opportunity', () => {
    const combat = startCombat(area(), scripted(15, 5), [
      { character: hero(), position: at(3, 5) },
      { character: goblin(), position: at(5, 6) },
    ])
    // The straight line enters then leaves the goblin's reach; a detour does not.
    const option = reachable(combat).get(standKey(at(7, 5)))
    expect(option?.provokes).toBe(0)
    expect(option?.path).toHaveLength(5)
    // No way out of its reach without an attack once adjacent.
    expect(reachable(duel(at(6, 5))).get(standKey(at(2, 5)))?.provokes).toBe(1)
  })
})

describe('move', () => {
  it('moves within reach, in as many moves as the movement allows', () => {
    const combat = duel(at(0, 11))
    expect(() => move(combat, at(11, 5))).toThrow(CombatError)
    const result = move(combat, at(8, 5))
    expect(result.path).toHaveLength(4)
    expect(result.opportunityAttacks).toEqual([])
    expect(currentCombatant(combat).position).toEqual(at(8, 5))
    // 3 of the 5 cells are spent: 2 are left, before or after the action.
    expect(currentCombatant(combat).movementLeft).toBe(2)
    expect(() => move(combat, at(11, 5))).toThrow(CombatError)
    defend(combat)
    move(combat, at(10, 5))
    expect(currentCombatant(combat).movementLeft).toBe(0)
    expect(reachable(combat).size).toBe(0)
    expect(() => move(combat, at(9, 5))).toThrow(CombatError)
  })

  it('shows what any character could reach', () => {
    const combat = duel(at(0, 11))
    const other = nth(combat, 1)
    expect(reachableBy(combat, other, 5).has(standKey(at(5, 11)))).toBe(true)
    expect(reachableBy(combat, other, 5).has(standKey(at(6, 11)))).toBe(false)
    expect(reachableBy(combat, other, 0).size).toBe(0)
  })

  it('provokes an attack of opportunity when leaving the reach of an enemy', () => {
    const combat = duel(at(6, 5), 15, 3) // goblin: d20 15 + 2 hits 11, 1d4 3 + 1
    const result = move(combat, at(2, 5))
    expect(result.opportunityAttacks).toHaveLength(1)
    expect(result.opportunityAttacks[0]?.damage).toBe(4)
    expect(currentCombatant(combat).character.hp).toBe(4)
    expect(currentCombatant(combat).position).toEqual(at(2, 5))
    expect(combat.order[1]?.opportunityUsed).toBe(true)
  })

  it('does not provoke while staying in reach', () => {
    const combat = duel(at(6, 5))
    const result = move(combat, at(7, 5))
    expect(result.opportunityAttacks).toEqual([])
  })

  it('does not provoke after disengaging', () => {
    const combat = duel(at(6, 5))
    expect(canDisengage(combat)).toBe(true)
    disengage(combat)
    expect(move(combat, at(2, 5)).opportunityAttacks).toEqual([])
  })

  it('does not provoke an enemy with a ranged weapon', () => {
    const combat = startCombat(area(), scripted(15, 5), [
      { character: hero(), position: at(5, 5) },
      { character: character('archer', 'enemy', {}, BOW), position: at(6, 5) },
    ])
    expect(move(combat, at(2, 5)).opportunityAttacks).toEqual([])
  })

  it('stops where the character is knocked out', () => {
    const combat = duel(at(6, 5), 15, 3)
    currentCombatant(combat).character.hp = 2
    const result = move(combat, at(2, 5))
    expect(result.path).toEqual([at(5, 5)])
    expect(result.opportunityAttacks[0]?.knockedOut).toBe(true)
    expect(currentCombatant(combat).position).toEqual(at(5, 5))
    expect(combatOutcome(combat)).toBe('defeat')
  })
})

describe('useAbility', () => {
  it('rolls the check and applies the damage', () => {
    const combat = duel(at(6, 5), 10, 2) // hero: d20 10 + 4 hits 11, 1d4 2 + 3
    const target = nth(combat, 1)
    const result = useAbility(combat, PUNCH, target)
    expect(result.check?.success).toBe(true)
    expect(result.damage).toBe(5)
    expect(target.character.hp).toBe(1)
    expect(() => useAbility(combat, PUNCH, target)).toThrow(CombatError)
  })

  it('does nothing on a miss', () => {
    const combat = duel(at(6, 5), 6) // 6 + 4 misses 11
    const result = useAbility(combat, PUNCH, nth(combat, 1))
    expect(result.check?.success).toBe(false)
    expect(result.damage).toBe(0)
  })

  it('doubles the damage on a natural 20 and knocks out', () => {
    const combat = duel(at(6, 5), 20, 1) // (1 + 3) x 2
    const result = useAbility(combat, PUNCH, nth(combat, 1))
    expect(result.damage).toBe(6) // the goblin only had 6 hit points
    expect(result.knockedOut).toBe(true)
    expect(combatOutcome(combat)).toBe('victory')
  })

  it('refuses a target out of range or of the wrong side', () => {
    const far = duel(at(8, 5))
    expect(abilityTargets(far, currentCombatant(far), PUNCH)).toEqual([])
    expect(() => useAbility(far, PUNCH, nth(far, 1))).toThrow(CombatError)
    // A refused action is not spent.
    expect(currentCombatant(far).acted).toBe(false)
    const near = duel(at(6, 5))
    expect(() => useAbility(near, PUNCH, currentCombatant(near))).toThrow(CombatError)
  })

  it('forbids a ranged attack with an enemy adjacent', () => {
    const entries = (goblinAt: Stand) => [
      { character: character('archer', 'party', { agi: 3 }, BOW), position: at(5, 5) },
      { character: goblin(), position: goblinAt },
    ]
    const shot = basicAttack(BOW)
    const adjacent = startCombat(area(), scripted(15, 5), entries(at(6, 5)))
    expect(abilityTargets(adjacent, currentCombatant(adjacent), shot)).toEqual([])
    const away = startCombat(area(), scripted(15, 5), entries(at(11, 5)))
    expect(abilityTargets(away, currentCombatant(away), shot)).toEqual([away.order[1]])
  })

  it('pays mana points and counts the uses per combat', () => {
    const bolt: ActiveAbility = {
      kind: 'active',
      id: 'bolt',
      name: 'Bolt',
      description: '',
      target: 'enemy',
      range: 5,
      radius: 0,
      conditions: [],
      check: { attribute: 'spi', versus: 'spi' },
      effects: [{ type: 'status', status: 'stunned', turns: 2 }],
      cost: { type: 'mp', amount: 2 },
    }
    const once: ActiveAbility = { ...bolt, id: 'once', cost: { type: 'perCombat', uses: 1 } }
    const combat = startCombat(area(), scripted(15, 5, 15, 15), [
      { character: character('mage', 'party', { spi: 0 }), position: at(5, 5) },
      { character: goblin(), position: at(8, 5) },
    ])
    const mage = currentCombatant(combat)
    const target = nth(combat, 1)
    expect(useAbility(combat, bolt, target).statuses).toEqual(['stunned'])
    expect(mage.character.mp).toBe(0)
    expect(target.statuses).toEqual([{ status: 'stunned', turns: 2 }])
    mage.acted = false
    expect(() => useAbility(combat, bolt, target)).toThrow(CombatError)
    useAbility(combat, once, target)
    mage.acted = false
    expect(() => useAbility(combat, once, target)).toThrow(CombatError)
  })

  it('heals an ally, a knocked out one included, without a roll', () => {
    const heal: ActiveAbility = {
      kind: 'active',
      id: 'heal',
      name: 'Heal',
      description: '',
      target: 'ally',
      range: 1,
      radius: 0,
      conditions: [],
      check: null,
      effects: [{ type: 'heal', formula: { count: 0, sides: 0, bonus: 20 } }],
      cost: { type: 'free' },
    }
    const combat = startCombat(area(), scripted(15, 10, 5), [
      { character: hero(), position: at(5, 5) },
      { character: hero('friend'), position: at(6, 5) },
      { character: goblin(), position: at(0, 0) },
    ])
    const friend = nth(combat, 1)
    friend.character.hp = 0
    const result = useAbility(combat, heal, friend)
    expect(result.check).toBeNull()
    expect(result.healed).toBe(8) // capped at the maximum
    expect(friend.character.hp).toBe(8)
  })

  it('rejects areas for now', () => {
    const combat = duel(at(6, 5))
    const blast: ActiveAbility = { ...PUNCH, id: 'blast', radius: 1 }
    expect(() => abilityTargets(combat, currentCombatant(combat), blast)).toThrow(CombatError)
  })
})

describe('aim', () => {
  const shot = basicAttack(BOW)
  const archer = (): Character => character('archer', 'party', { agi: 3 }, BOW)

  /** Archer acting first, then the goblin and whoever else, on `ground`. */
  function shooting(
    ground: WalkArea,
    archerAt: Stand,
    goblinAt: Stand,
    others: { character: Character; position: Stand }[] = [],
    ...rolls: number[]
  ): Combat {
    return startCombat(ground, scripted(20, 1, ...others.map(() => 1), ...rolls), [
      { character: archer(), position: archerAt },
      { character: goblin(), position: goblinAt },
      ...others,
    ])
  }

  it('reaches the range of the ability on flat ground, with a normal roll', () => {
    const combat = shooting(area(), at(1, 5), at(7, 5))
    expect(aim(combat, nth(combat, 0), shot, nth(combat, 1))).toEqual({
      distance: 6,
      range: 6,
      inRange: true,
      blocked: false,
      situations: [],
      mode: 'normal',
    })
    nth(combat, 1).position = at(8, 5)
    expect(aim(combat, nth(combat, 0), shot, nth(combat, 1)).inRange).toBe(false)
    expect(abilityTargets(combat, nth(combat, 0), shot)).toEqual([])
  })

  it('gains 1 cell of range per cell of height, up to 3, and an advantage', () => {
    const tower = (levels: number): Combat =>
      shooting(area([{ x: 1, z: 5, levels }]), at(1, 5, FLOOR + levels), at(10, 5))
    const reach = (levels: number) => {
      const combat = tower(levels)
      return aim(combat, nth(combat, 0), shot, nth(combat, 1))
    }
    expect(reach(1)).toMatchObject({ range: 6, situations: [], mode: 'normal' })
    expect(reach(2)).toMatchObject({ range: 7, situations: ['higher'], mode: 'advantage' })
    expect(reach(5)).toMatchObject({ range: 8, inRange: false })
    expect(reach(6)).toMatchObject({ range: 9, inRange: true })
    expect(reach(12)).toMatchObject({ range: 9 })
  })

  it('gives nothing to who shoots from lower', () => {
    const combat = shooting(area([{ x: 7, z: 5, levels: 4 }]), at(1, 5), at(7, 5, FLOOR + 4))
    expect(aim(combat, nth(combat, 0), shot, nth(combat, 1))).toMatchObject({
      range: 6,
      inRange: true,
      situations: [],
    })
  })

  it('is blocked by terrain on the line of sight', () => {
    const combat = shooting(area([{ x: 4, z: 5, levels: 4 }]), at(1, 5), at(7, 5))
    expect(aim(combat, nth(combat, 0), shot, nth(combat, 1)).blocked).toBe(true)
    expect(abilityTargets(combat, nth(combat, 0), shot)).toEqual([])
    expect(() => useAbility(combat, shot, nth(combat, 1))).toThrow(CombatError)
    // A wall 1 cell high does not hide.
    const low = shooting(area([{ x: 4, z: 5, levels: 2 }]), at(1, 5), at(7, 5))
    expect(abilityTargets(low, nth(low, 0), shot)).toEqual([nth(low, 1)])
  })

  it('has a disadvantage with a standing character on the line, ally or enemy', () => {
    for (const between of [hero('friend'), goblin('other')]) {
      // Both d20 of the disadvantage: 18 and 3; the 3 is kept and misses.
      const combat = shooting(
        area(),
        at(1, 5),
        at(7, 5),
        [{ character: between, position: at(4, 5) }],
        18,
        3,
      )
      const user = nth(combat, 0)
      expect(aim(combat, user, shot, nth(combat, 1))).toMatchObject({
        blocked: false,
        situations: ['screened'],
        mode: 'disadvantage',
      })
      const result = useAbility(combat, shot, nth(combat, 1))
      expect(result.check?.rolls).toEqual([18, 3])
      expect(result).toMatchObject({ situations: ['screened'], mode: 'disadvantage' })
    }
  })

  it('is not screened by a knocked out character, nor by one beside the line', () => {
    const down = hero('down')
    const combat = shooting(area(), at(1, 5), at(7, 5), [
      { character: down, position: at(4, 5) },
      { character: hero('aside'), position: at(4, 6) },
    ])
    down.hp = 0
    expect(aim(combat, nth(combat, 0), shot, nth(combat, 1)).situations).toEqual([])
  })

  it('gives the advantage of height in melee too, and no line of sight is needed', () => {
    const combat = startCombat(area([{ x: 5, z: 5, levels: 2 }]), scripted(15, 5), [
      { character: hero(), position: at(5, 5, FLOOR + 2) },
      { character: goblin(), position: at(6, 5) },
    ])
    expect(aim(combat, nth(combat, 0), PUNCH, nth(combat, 1))).toMatchObject({
      range: 1,
      inRange: true,
      blocked: false,
      situations: ['higher'],
      mode: 'advantage',
    })
  })
})

describe('help and defend', () => {
  it('gives advantage to the next check of the helped ally', () => {
    const rng = scripted(15, 10, 5, 3, 18, 1)
    const combat = startCombat(area(), rng, [
      { character: hero(), position: at(5, 5) },
      { character: hero('friend'), position: at(5, 6) },
      { character: goblin(), position: at(6, 5) },
    ])
    const friend = nth(combat, 1)
    expect(canHelp(combat, friend)).toBe(true)
    expect(canHelp(combat, nth(combat, 2))).toBe(false)
    help(combat, friend)
    endTurn(combat)
    const result = useAbility(combat, PUNCH, nth(combat, 2))
    expect(result.check?.rolls).toEqual([3, 18])
    expect(result.check?.natural).toBe(18)
    expect(friend.helped).toBe(false)
  })

  it('gives disadvantage against a defender until its next turn', () => {
    const combat = duel(at(6, 5), 18, 3, 10, 1)
    const heroC = nth(combat, 0)
    const goblinC = nth(combat, 1)
    defend(combat)
    endTurn(combat)
    const first = useAbility(combat, PUNCH, heroC)
    expect(first.check?.rolls).toEqual([18, 3])
    expect(first.check?.natural).toBe(3)
    endTurn(combat) // back to the hero: it no longer defends
    expect(heroC.defending).toBe(false)
    endTurn(combat)
    expect(useAbility(combat, PUNCH, heroC).check?.rolls).toEqual([10])
    expect(goblinC.acted).toBe(true)
  })

  it('cancels advantage and disadvantage', () => {
    const combat = duel(at(6, 5), 12, 1)
    const heroC = nth(combat, 0)
    const goblinC = nth(combat, 1)
    heroC.helped = true
    goblinC.defending = true
    expect(useAbility(combat, PUNCH, goblinC).check?.rolls).toEqual([12])
  })

  it('needs an adjacent enemy to disengage', () => {
    const combat = duel(at(9, 9))
    expect(canDisengage(combat)).toBe(false)
    expect(() => {
      disengage(combat)
    }).toThrow(CombatError)
  })
})

describe('endTurn', () => {
  it('passes to the next standing character and counts the rounds', () => {
    const combat = startCombat(area(), scripted(15, 10, 5), [
      { character: hero(), position: at(5, 5) },
      { character: goblin(), position: at(9, 9) },
      { character: hero('down'), position: at(1, 1) },
    ])
    nth(combat, 2).character.hp = 0
    move(combat, at(5, 6))
    defend(combat)
    endTurn(combat)
    expect(currentCombatant(combat).character.id).toBe('goblin')
    endTurn(combat)
    expect(currentCombatant(combat).character.id).toBe('hero')
    expect(combat.round).toBe(2)
    expect(currentCombatant(combat)).toMatchObject({
      movementLeft: 5,
      acted: false,
      defending: false,
    })
  })

  it('gives back the attack of opportunity each turn', () => {
    const combat = duel(at(6, 5), 2) // the goblin misses
    move(combat, at(2, 5))
    expect(combat.order[1]?.opportunityUsed).toBe(true)
    endTurn(combat)
    expect(combat.order[1]?.opportunityUsed).toBe(false)
  })

  it('counts down the statuses of the character ending its turn', () => {
    const combat = duel(at(9, 9))
    currentCombatant(combat).statuses = [
      { status: 'slowed', turns: 2 },
      { status: 'prone', turns: 1 },
    ]
    endTurn(combat)
    expect(combat.order[0]?.statuses).toEqual([{ status: 'slowed', turns: 1 }])
  })

  it('refuses actions of a knocked out character', () => {
    const combat = duel(at(6, 5))
    currentCombatant(combat).character.hp = 0
    expect(() => {
      defend(combat)
    }).toThrow(CombatError)
    expect(() => move(combat, at(5, 6))).toThrow(CombatError)
  })
})

describe('end of combat', () => {
  it('is lost when the party is down, allies or not', () => {
    const combat = startCombat(area(), scripted(15, 10, 5), [
      { character: hero(), position: at(5, 5) },
      { character: character('ally', 'ally'), position: at(4, 5) },
      { character: goblin(), position: at(9, 9) },
    ])
    expect(combatOutcome(combat)).toBe('ongoing')
    nth(combat, 0).character.hp = 0
    expect(combatOutcome(combat)).toBe('defeat')
  })

  it('gets knocked out party members back up at a third of their hit points', () => {
    const combat = duel(at(9, 9))
    const heroC = nth(combat, 0)
    const goblinC = nth(combat, 1)
    heroC.character.hp = 0
    goblinC.character.hp = 0
    expect(recoverAfterVictory(combat)).toEqual([heroC])
    expect(heroC.character.hp).toBe(3) // 8 / 3, rounded up
    expect(goblinC.character.hp).toBe(0)
  })
})
