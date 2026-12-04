import { describe, expect, it } from 'vitest'
import type { CharacterSheet } from './character'
import {
  UNARMED,
  checkBonus,
  createCharacter,
  defense,
  initiativeBonus,
  isKnockedOut,
  levelBonus,
  maxHp,
  maxMp,
  resistance,
  weaponOf,
} from './character'

function sheet(overrides: Partial<CharacterSheet> = {}): CharacterSheet {
  return {
    id: 'c1',
    name: 'Test',
    classId: 'fighter',
    faction: 'party',
    level: 1,
    attributes: { str: 3, agi: 1, con: 2, spi: 0 },
    weapon: null,
    armor: null,
    abilities: [],
    ...overrides,
  }
}

describe('derived values', () => {
  it('level bonus is half the level, rounded up', () => {
    expect([1, 2, 3, 4, 5].map(levelBonus)).toEqual([1, 1, 2, 2, 3])
  })

  it('hit points are (6 + con) x level', () => {
    expect(maxHp(sheet())).toBe(8)
    expect(maxHp(sheet({ level: 4 }))).toBe(32)
  })

  it('hit points keep at least 1 per level', () => {
    expect(maxHp(sheet({ level: 3, attributes: { str: 0, agi: 0, con: -9, spi: 0 } }))).toBe(3)
  })

  it('mana points are (2 + spi) x level, never negative', () => {
    expect(maxMp(sheet({ level: 3, attributes: { str: 0, agi: 0, con: 0, spi: 3 } }))).toBe(15)
    expect(maxMp(sheet({ attributes: { str: 0, agi: 0, con: 0, spi: -4 } }))).toBe(0)
  })

  it('defense is 10 + agi + armour', () => {
    expect(defense(sheet())).toBe(11)
    expect(defense(sheet({ armor: { name: 'Mail', defense: 4 } }))).toBe(15)
  })

  it('resistance is 10 + attribute + level bonus', () => {
    expect(resistance(sheet({ level: 3 }), 'con')).toBe(14)
    expect(resistance(sheet({ level: 3 }), 'spi')).toBe(12)
  })

  it('check bonus is attribute + level bonus', () => {
    expect(checkBonus(sheet({ level: 4 }), 'str')).toBe(5)
  })

  it('initiative bonus is agi', () => {
    expect(initiativeBonus(sheet())).toBe(1)
  })
})

describe('character', () => {
  it('starts at full hit and mana points', () => {
    const c = createCharacter(sheet({ level: 2 }))
    expect(c.hp).toBe(16)
    expect(c.mp).toBe(4)
    expect(isKnockedOut(c)).toBe(false)
  })

  it('copies the ability list', () => {
    const abilities = ['cleave']
    const c = createCharacter(sheet({ abilities }))
    c.abilities.push('taunt')
    expect(abilities).toEqual(['cleave'])
  })

  it('rejects bad levels', () => {
    expect(() => createCharacter(sheet({ level: 0 }))).toThrow(RangeError)
    expect(() => createCharacter(sheet({ level: 1.5 }))).toThrow(RangeError)
  })

  it('is knocked out at 0 hit points', () => {
    const c = createCharacter(sheet())
    c.hp = 0
    expect(isKnockedOut(c)).toBe(true)
  })

  it('fights unarmed without a weapon', () => {
    expect(weaponOf(sheet())).toBe(UNARMED)
    const bow = { name: 'Bow', damage: { count: 1, sides: 6 }, attribute: 'agi', range: 6 } as const
    expect(weaponOf(sheet({ weapon: bow }))).toBe(bow)
  })
})
