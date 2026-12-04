/**
 * Seeded sequential random number generator for the game rules.
 *
 * Layer: core (pure TypeScript, unit-tested).
 *
 * A run is one seed: the order of the maps, the enemy groups, the reward
 * draws and every dice roll come from generators created here, so a run
 * can be replayed and tested. Unlike the lattice hashes of `noise.ts`
 * (a value per position), this is a stream: each call advances the state.
 *
 * Algorithm: mulberry32 (32-bit state, 32-bit integer maths only, so the
 * same seed gives the same stream on every platform).
 */

/** A deterministic stream of random numbers. */
export interface Rng {
  /** Next number in [0, 1). */
  next(): number
  /** Next integer in [min, max], both included. `min` and `max` are integers, `min <= max`. */
  int(min: number, max: number): number
  /** One element of a non-empty array. */
  pick<T>(items: readonly T[]): T
  /** Current state: `createRng(state())` continues the same stream (save and replay). */
  state(): number
}

/**
 * Create a generator from a seed (truncated to an unsigned 32-bit integer).
 *
 * @throws RangeError from `int` on a bad range and from `pick` on an empty array.
 */
export function createRng(seed: number): Rng {
  let s = seed >>> 0
  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (min: number, max: number): number => {
    if (!Number.isInteger(min) || !Number.isInteger(max) || min > max) {
      throw new RangeError(`Bad integer range: [${min}, ${max}]`)
    }
    return min + Math.floor(next() * (max - min + 1))
  }
  return {
    next,
    int,
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new RangeError('Cannot pick from an empty array')
      return items[int(0, items.length - 1)] as T
    },
    state: () => s,
  }
}
