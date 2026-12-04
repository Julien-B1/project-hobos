/**
 * Dice: the single d20 check of the game and damage formulas.
 *
 * Layer: core (pure TypeScript, unit-tested).
 *
 * Every resolution is the same check: `d20 + bonus >= target`, rolled by
 * the acting character (attacks and spells alike; nobody rolls a save).
 * The only situational modifiers are advantage and disadvantage: they
 * cancel one for one and never stack, so a check is rolled with one d20,
 * or with two keeping the highest or the lowest.
 */
import type { Rng } from './rng'

/** How the d20 of a check is rolled. */
export type RollMode = 'normal' | 'advantage' | 'disadvantage'

/**
 * Roll mode from the number of sources of advantage and of disadvantage.
 * They cancel one for one; what is left gives one advantage or one
 * disadvantage, whatever its count.
 */
export function rollMode(advantages: number, disadvantages: number): RollMode {
  if (advantages > disadvantages) return 'advantage'
  if (disadvantages > advantages) return 'disadvantage'
  return 'normal'
}

/** Outcome of a d20 check. */
export interface CheckResult {
  /** The d20 kept (1 to 20), before the bonus. */
  natural: number
  /** Every d20 rolled: one, or two with advantage or disadvantage. */
  rolls: number[]
  /** `natural + bonus`. */
  total: number
  /** True when the check succeeds. */
  success: boolean
  /** True on a natural 20: the damage is doubled. */
  critical: boolean
}

/**
 * Roll a check: `d20 + bonus >= target`.
 * A natural 20 always succeeds and is critical; a natural 1 always fails
 * (and has no other consequence).
 */
export function rollCheck(
  rng: Rng,
  bonus: number,
  target: number,
  mode: RollMode = 'normal',
): CheckResult {
  const rolls = mode === 'normal' ? [rng.int(1, 20)] : [rng.int(1, 20), rng.int(1, 20)]
  const natural = mode === 'disadvantage' ? Math.min(...rolls) : Math.max(...rolls)
  const total = natural + bonus
  const critical = natural === 20
  const success = critical || (natural !== 1 && total >= target)
  return { natural, rolls, total, success, critical }
}

/** A dice formula such as 1d8+2: `count` dice of `sides` faces plus a flat `bonus`. */
export interface DiceFormula {
  /** Number of dice (0 for a flat amount). */
  count: number
  /** Faces per die. */
  sides: number
  /** Flat amount added to the dice (default 0). */
  bonus?: number
}

/**
 * Roll a formula plus an extra flat `modifier` (an attribute, usually).
 * A critical doubles the whole amount. Never below 0.
 */
export function rollDice(rng: Rng, formula: DiceFormula, modifier = 0, critical = false): number {
  let sum = (formula.bonus ?? 0) + modifier
  for (let i = 0; i < formula.count; i++) sum += rng.int(1, formula.sides)
  return Math.max(0, critical ? sum * 2 : sum)
}

/** Text of a formula, such as `1d8+2`, `2d6` or `3`. */
export function formatDice(formula: DiceFormula): string {
  const bonus = formula.bonus ?? 0
  if (formula.count === 0) return String(bonus)
  const dice = `${formula.count}d${formula.sides}`
  if (bonus === 0) return dice
  return bonus > 0 ? `${dice}+${bonus}` : `${dice}${bonus}`
}
