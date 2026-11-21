import { describe, expect, it } from 'vitest'
import { AnimationClip, Group, Object3D } from 'three'
import { Character, RUN_SPEED, WALK_SPEED, gaitFor } from './character'

describe('armed default idle', () => {
  it('starts with the sword in hand and keeps it there when returning to idle', () => {
    const model = new Group()
    const hand = new Object3D()
    hand.name = 'Socket_Grip_R'
    hand.position.x = 1
    const sheath = new Object3D()
    sheath.name = 'Socket_Sheath_Sword'
    sheath.position.x = -1
    model.add(hand, sheath)
    const character = new Character(model, {
      clips: [new AnimationClip('guard', 4, []), new AnimationClip('walk', 1, [])],
      names: { idle: 'guard', walk: 'walk' },
      rules: { guard: { weapon: 'sword', loop: true } },
      sockets: new Map([
        [hand.name, hand],
        [sheath.name, sheath],
      ]),
      weapon: { model: new Group(), kind: 'sword' },
    })
    try {
      character.update(0, () => null)
      const sword = character.decals.find((o) => o.name === 'weapon-sword')
      expect(sword?.matrix.elements[12]).toBeGreaterThan(0)
      expect(character.play('guard')).toBe(true)
      character.update(0.5, () => null)
      expect(sword?.matrix.elements[12]).toBeGreaterThan(0)
    } finally {
      character.dispose()
    }
  })
})

describe('gaitFor', () => {
  it('walks 1 or 2 cells and runs farther', () => {
    expect(gaitFor(0)).toBe('idle')
    expect(gaitFor(1)).toBe('walk')
    expect(gaitFor(2)).toBe('walk')
    expect(gaitFor(3)).toBe('run')
  })

  it('runs twice as fast as it walks', () => {
    expect(RUN_SPEED / WALK_SPEED).toBeCloseTo(2)
  })
})
