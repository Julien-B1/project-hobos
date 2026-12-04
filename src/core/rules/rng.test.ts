import { describe, expect, it } from 'vitest'
import { createRng } from './rng'

describe('seeded rng', () => {
  it('gives the same stream for the same seed', () => {
    const a = createRng(42)
    const b = createRng(42)
    for (let i = 0; i < 20; i++) expect(a.next()).toBe(b.next())
  })

  it('gives different streams for different seeds', () => {
    const a = createRng(1)
    const b = createRng(2)
    const same = Array.from({ length: 10 }, () => a.next() === b.next())
    expect(same.every(Boolean)).toBe(false)
  })

  it('stays in [0, 1)', () => {
    const rng = createRng(7)
    for (let i = 0; i < 1000; i++) {
      const v = rng.next()
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })

  it('draws integers over the whole inclusive range', () => {
    const rng = createRng(3)
    const seen = new Set<number>()
    for (let i = 0; i < 2000; i++) seen.add(rng.int(1, 20))
    expect([...seen].sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
  })

  it('rejects bad ranges and empty picks', () => {
    const rng = createRng(0)
    expect(() => rng.int(2, 1)).toThrow(RangeError)
    expect(() => rng.int(0.5, 2)).toThrow(RangeError)
    expect(() => rng.pick([])).toThrow(RangeError)
  })

  it('picks elements of the array', () => {
    const rng = createRng(9)
    const items = ['a', 'b', 'c'] as const
    for (let i = 0; i < 50; i++) expect(items).toContain(rng.pick(items))
  })

  it('resumes a stream from its state', () => {
    const a = createRng(123)
    a.next()
    a.next()
    const b = createRng(a.state())
    expect(b.next()).toBe(a.next())
  })
})
