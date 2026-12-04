/**
 * Enemy behaviour: what a character played by the game does on its turn.
 *
 * Layer: core (pure TypeScript, unit-tested).
 *
 * One behaviour for now, a melee brawler: attack an adjacent opponent,
 * else walk next to the closest one (by the path provoking the fewest
 * attacks of opportunity) and attack, else come as close as the move
 * allows. It only decides: the caller plays the plan with `move` and
 * `useAbility` of `combat.ts`. Ranged weapons and abilities are not used
 * yet.
 */
import type { Stand } from '../navigation/walkArea'
import type { Combat, Combatant, MoveOption } from './combat'
import { adjacentEnemies, currentCombatant, isAdjacent, reachable, sameSide } from './combat'
import { isKnockedOut } from './character'

/** What the current character will do this turn. */
export interface EnemyPlan {
  /** Stand to move to first; null to stay. */
  readonly moveTo: Stand | null
  /** Opponent to hit with the basic attack, after the move; null for none. */
  readonly attack: Combatant | null
}

/** Horizontal distance in cells, diagonals counting 1. */
function cells(a: Stand, b: Stand): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))
}

/** The weakest of `targets` (fewest hit points; the first on a tie). */
function weakest(targets: readonly Combatant[]): Combatant | null {
  let best: Combatant | null = null
  for (const t of targets) if (!best || t.character.hp < best.character.hp) best = t
  return best
}

/** Plan the turn of the current character (see the module comment). */
export function planEnemyTurn(combat: Combat): EnemyPlan {
  const self = currentCombatant(combat)
  const opponents = combat.order.filter((c) => !sameSide(c, self) && !isKnockedOut(c.character))
  if (opponents.length === 0 || isKnockedOut(self.character)) {
    return { moveTo: null, attack: null }
  }
  const inReach = weakest(adjacentEnemies(combat, self))
  if (inReach) return { moveTo: null, attack: inReach }

  /** Lower is better: attacks provoked first, then steps. */
  const cost = (o: MoveOption): number => o.provokes * 1000 + o.path.length
  let strike: { option: MoveOption; target: Combatant } | null = null
  let approach: { option: MoveOption; distance: number } | null = null
  for (const option of reachable(combat).values()) {
    const target = weakest(opponents.filter((c) => isAdjacent(c.position, option.stand)))
    if (target) {
      if (!strike || cost(option) < cost(strike.option)) strike = { option, target }
      continue
    }
    const distance = Math.min(...opponents.map((c) => cells(c.position, option.stand)))
    if (
      !approach ||
      distance < approach.distance ||
      (distance === approach.distance && cost(option) < cost(approach.option))
    ) {
      approach = { option, distance }
    }
  }
  if (strike) return { moveTo: strike.option.stand, attack: strike.target }
  // Moving is pointless when it brings no closer.
  const now = Math.min(...opponents.map((c) => cells(c.position, self.position)))
  if (approach && approach.distance < now) return { moveTo: approach.option.stand, attack: null }
  return { moveTo: null, attack: null }
}
