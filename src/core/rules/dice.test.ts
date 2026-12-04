import { describe, expect, it } from 'vitest'
import { formatDice, rollCheck, rollDice, rollMode } from './dice'
import type { Rng } from './rng'
import { createRng } from './rng'

/** A generator whose `int` returns the given values in order (dice only use `int`). */
function scripted(...values: number[]): Rng {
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
  }
}

describe('rollMode', () => {
  it('cancels advantage and disadvantage one for one', () => {
    expect(rollMode(0, 0)).toBe('normal')
    expect(rollMode(1, 1)).toBe('normal')
    expect(rollMode(2, 1)).toBe('advantage')
    expect(rollMode(1, 3)).toBe('disadvantage')
  })
})

describe('rollCheck', () => {
  it('succeeds when d20 + bonus reaches the target', () => {
    expect(rollCheck(scripted(10), 3, 13).success).toBe(true)
    expect(rollCheck(scripted(10), 3, 14).success).toBe(false)
  })

  it('reports natural, total and rolls', () => {
    expect(rollCheck(scripted(7), 2, 10)).toEqual({
      natural: 7,
      rolls: [7],
      total: 9,
      success: false,
      critical: false,
    })
  })

  it('keeps the highest die with advantage and the lowest with disadvantage', () => {
    expect(rollCheck(scripted(4, 15), 0, 10, 'advantage').natural).toBe(15)
    expect(rollCheck(scripted(4, 15), 0, 10, 'disadvantage').natural).toBe(4)
  })

  it('always succeeds and is critical on a natural 20', () => {
    const result = rollCheck(scripted(20), -5, 99)
    expect(result.success).toBe(true)
    expect(result.critical).toBe(true)
  })

  it('always fails on a natural 1', () => {
    const result = rollCheck(scripted(1), 50, 5)
    expect(result.success).toBe(false)
    expect(result.critical).toBe(false)
  })

  it('rolls a d20 in 1..20 with a real generator', () => {
    const rng = createRng(11)
    for (let i = 0; i < 500; i++) {
      const { natural } = rollCheck(rng, 0, 10, 'advantage')
      expect(natural).toBeGreaterThanOrEqual(1)
      expect(natural).toBeLessThanOrEqual(20)
    }
  })
})

describe('rollDice', () => {
  it('sums the dice, the formula bonus and the modifier', () => {
    expect(rollDice(scripted(3, 5), { count: 2, sides: 6, bonus: 1 }, 2)).toBe(11)
  })

  it('doubles the whole amount on a critical', () => {
    expect(rollDice(scripted(4), { count: 1, sides: 8 }, 3, true)).toBe(14)
  })

  it('never goes below 0', () => {
    expect(rollDice(scripted(1), { count: 1, sides: 4 }, -3)).toBe(0)
  })

  it('handles flat amounts', () => {
    expect(rollDice(scripted(), { count: 0, sides: 0, bonus: 5 })).toBe(5)
  })
})

describe('formatDice', () => {
  it('writes the usual notation', () => {
    expect(formatDice({ count: 1, sides: 8, bonus: 2 })).toBe('1d8+2')
    expect(formatDice({ count: 2, sides: 6 })).toBe('2d6')
    expect(formatDice({ count: 1, sides: 4, bonus: -1 })).toBe('1d4-1')
    expect(formatDice({ count: 0, sides: 0, bonus: 3 })).toBe('3')
  })
})
