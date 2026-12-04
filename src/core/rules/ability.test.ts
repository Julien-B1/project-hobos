import { describe, expect, it } from 'vitest'
import type { ActiveAbility } from './ability'
import { BASIC_ATTACK_ID, basicAttack, canPay } from './ability'
import { UNARMED, createCharacter } from './character'

const caster = createCharacter({
  id: 'c1',
  name: 'Caster',
  classId: 'mage',
  faction: 'party',
  level: 1,
  attributes: { str: 0, agi: 1, con: 0, spi: 3 },
  weapon: null,
  armor: null,
  abilities: [],
})

function ability(cost: ActiveAbility['cost']): ActiveAbility {
  return {
    kind: 'active',
    id: 'test',
    name: 'Test',
    description: '',
    target: 'enemy',
    range: 5,
    radius: 0,
    conditions: [],
    check: { attribute: 'spi', versus: 'defense' },
    effects: [{ type: 'damage', formula: { count: 1, sides: 6 }, attribute: 'spi' }],
    cost,
  }
}

describe('basicAttack', () => {
  it('is a free melee attack for a melee weapon', () => {
    const attack = basicAttack(UNARMED)
    expect(attack.id).toBe(BASIC_ATTACK_ID)
    expect(attack.range).toBe(1)
    expect(attack.conditions).toEqual(['adjacentEnemy'])
    expect(attack.check).toEqual({ attribute: 'str', versus: 'defense' })
    expect(attack.effects).toEqual([{ type: 'damage', formula: UNARMED.damage, attribute: 'str' }])
    expect(attack.cost).toEqual({ type: 'free' })
  })

  it('forbids a ranged weapon with an enemy adjacent', () => {
    const attack = basicAttack({
      name: 'Bow',
      damage: { count: 1, sides: 6 },
      attribute: 'agi',
      range: 6,
    })
    expect(attack.range).toBe(6)
    expect(attack.conditions).toEqual(['noAdjacentEnemy'])
    expect(attack.check?.attribute).toBe('agi')
  })
})

describe('canPay', () => {
  it('always pays a free ability', () => {
    expect(canPay(caster, ability({ type: 'free' }))).toBe(true)
  })

  it('needs enough mana points', () => {
    expect(caster.mp).toBe(5)
    expect(canPay(caster, ability({ type: 'mp', amount: 5 }))).toBe(true)
    expect(canPay(caster, ability({ type: 'mp', amount: 6 }))).toBe(false)
  })

  it('counts the uses of the combat', () => {
    const limited = ability({ type: 'perCombat', uses: 2 })
    expect(canPay(caster, limited)).toBe(true)
    expect(canPay(caster, limited, 1)).toBe(true)
    expect(canPay(caster, limited, 2)).toBe(false)
  })
})
