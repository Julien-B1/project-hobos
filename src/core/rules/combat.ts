/**
 * Combat turn: initiative, moves, actions and attacks of opportunity.
 *
 * Layer: core (pure TypeScript, unit-tested).
 *
 * A {@link Combat} holds the characters on a map in initiative order and
 * whose turn it is. The functions below change it in place (and the hit
 * and mana points of the characters, which outlive the combat) and return
 * what happened, for the display. An illegal call throws; the queries
 * ({@link reachable}, {@link abilityTargets}, {@link canHelp}...) say
 * beforehand what is legal.
 *
 * A turn is one move and one action, in any order, then {@link endTurn}.
 * Rules: wiki page _Gameplay_.
 *
 * Positions are stands of the walk area (voxel coordinates of the surface
 * voxel under the feet). {@link aim} says how an ability reaches a
 * target: range, height and line of sight. Not handled yet: areas, items,
 * the effect of statuses and of passives.
 */
import type { Stand, WalkArea } from '../navigation/walkArea'
import { CLEARANCE, MAX_STEP, standKey } from '../navigation/walkArea'
import type { ActiveAbility, StatusId } from './ability'
import { basicAttack, canPay } from './ability'
import type { Character } from './character'
import {
  MOVEMENT,
  checkBonus,
  defense,
  initiativeBonus,
  isKnockedOut,
  maxHp,
  resistance,
  weaponOf,
} from './character'
import type { CheckResult, RollMode } from './dice'
import { rollCheck, rollDice, rollMode } from './dice'
import { sightLine } from './lineOfSight'
import type { Rng } from './rng'

/** A status on a character and the turns it still lasts. */
export interface ActiveStatus {
  status: StatusId
  /** Turns of the character left, 1 or more. */
  turns: number
}

/** A character in a combat: where it stands and the state of its turn. */
export interface Combatant {
  /** The sheet; its hit and mana points change during the combat. */
  character: Character
  /** Where it stands (voxel coordinates of the surface voxel under the feet). */
  position: Stand
  /** Initiative rolled at the start: d20 + agi. */
  initiative: number
  /**
   * Cells of movement left this turn ({@link MOVEMENT} at its start). A
   * turn's movement can be split into several moves, before and after the
   * action.
   */
  movementLeft: number
  /** The action of the current turn is used. */
  acted: boolean
  /** Took the Disengage action this turn: its later moves provoke no attack of opportunity. */
  disengaged: boolean
  /** Took the Defend action: checks of the other side against it have disadvantage until its next turn. */
  defending: boolean
  /** Was helped: its next check has advantage. */
  helped: boolean
  /** Made its attack of opportunity of the turn being played. */
  opportunityUsed: boolean
  /** Uses of the abilities limited per combat, by ability id. */
  uses: Record<string, number>
  statuses: ActiveStatus[]
}

/** A combat on a map. */
export interface Combat {
  /** Walk area of the map. */
  area: WalkArea
  /** Source of every roll. */
  rng: Rng
  /** Every character, in initiative order (highest first). */
  order: Combatant[]
  /** Index in `order` of the character whose turn it is. */
  turnIndex: number
  /** 1 for the first round; +1 each time the order wraps. */
  round: number
}

/** State of a combat: won when every enemy is knocked out, lost when the whole party is. */
export type CombatOutcome = 'ongoing' | 'victory' | 'defeat'

/** Voxel levels in one cell of height (a cell is 1 world unit, a voxel half of it). */
export const LEVELS_PER_CELL = 2

/** Most cells of range a ranged ability gains from shooting down. */
export const MAX_HEIGHT_RANGE = 3

/**
 * A situation changing a check: `higher` and `helped` each give an
 * advantage, `defending` and `screened` (a character on the line of a
 * ranged ability) each a disadvantage.
 */
export type Situation = 'higher' | 'helped' | 'defending' | 'screened'

/** How an ability of a character reaches a target: see {@link aim}. */
export interface Aim {
  /** Horizontal distance in cells, diagonals counting 1. */
  distance: number
  /** Reach of the ability from there, height bonus included, in cells. */
  range: number
  /** The target is within `range` (adjacent, for a melee ability). */
  inRange: boolean
  /** Terrain cuts the line of sight (ranged abilities only). */
  blocked: boolean
  /** What would change the check, were it rolled now. */
  situations: Situation[]
  /** How the d20 of the check would be rolled. */
  mode: RollMode
}

/** What an ability did to its target. */
export interface AbilityResult {
  user: Combatant
  target: Combatant
  ability: ActiveAbility
  /** The check rolled; `null` when the ability has none. */
  check: CheckResult | null
  /** What changed the check (empty without a check). */
  situations: Situation[]
  /** How the d20 of the check was rolled. */
  mode: RollMode
  /** Hit points lost by the target. */
  damage: number
  /** Hit points regained by the target. */
  healed: number
  /** Statuses put on the target. */
  statuses: StatusId[]
  /** The target went down to 0 hit points. */
  knockedOut: boolean
}

/** A destination of the move of a turn. */
export interface MoveOption {
  stand: Stand
  /** Stands walked, from the start (included) to `stand`. */
  path: Stand[]
  /** Attacks of opportunity the path provokes (the least possible for this destination). */
  provokes: number
}

/** What a move did. */
export interface MoveResult {
  /** Stands actually walked, start included; shorter than planned when knocked out on the way. */
  path: Stand[]
  /** Attacks of opportunity suffered, in order. */
  opportunityAttacks: AbilityResult[]
}

/** Thrown by an illegal call (wrong turn, move or action already used, bad target...). */
export class CombatError extends Error {
  override name = 'CombatError'
}

/**
 * Start a combat: roll the initiative of everybody (d20 + agi, once) and
 * begin the first turn. Ties go to the highest agility, then to the order
 * of `entries`.
 *
 * @throws CombatError when two characters share a stand or an id.
 */
export function startCombat(
  area: WalkArea,
  rng: Rng,
  entries: readonly { character: Character; position: Stand }[],
): Combat {
  const stands = new Set(entries.map((e) => standKey(e.position)))
  const ids = new Set(entries.map((e) => e.character.id))
  if (stands.size !== entries.length) throw new CombatError('Two characters on the same stand')
  if (ids.size !== entries.length) throw new CombatError('Two characters with the same id')
  const order = entries.map(({ character, position }): Combatant => ({
    character,
    position: { ...position },
    initiative: rng.int(1, 20) + initiativeBonus(character),
    movementLeft: MOVEMENT,
    acted: false,
    disengaged: false,
    defending: false,
    helped: false,
    opportunityUsed: false,
    uses: {},
    statuses: [],
  }))
  // Array.prototype.sort is stable: equal keys keep the order of `entries`.
  order.sort(
    (a, b) =>
      b.initiative - a.initiative || b.character.attributes.agi - a.character.attributes.agi,
  )
  const combat: Combat = { area, rng, order, turnIndex: 0, round: 1 }
  if (combatOutcome(combat) === 'ongoing') {
    while (isKnockedOut(currentCombatant(combat).character)) combat.turnIndex++
  }
  return combat
}

/** The character whose turn it is. */
export function currentCombatant(combat: Combat): Combatant {
  const who = combat.order[combat.turnIndex]
  if (!who) throw new CombatError('Empty combat')
  return who
}

/** True when both fight on the same side: party and allies against enemies. */
export function sameSide(a: Combatant, b: Combatant): boolean {
  return (a.character.faction === 'enemy') === (b.character.faction === 'enemy')
}

/**
 * True when two stands are adjacent: in neighbouring columns (the 8
 * around) and at most {@link MAX_STEP} levels apart, the height a move
 * can climb. A character at the foot of a cliff is not adjacent to one on
 * its top.
 */
export function isAdjacent(a: Stand, b: Stand): boolean {
  const reach = Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))
  return reach === 1 && Math.abs(a.y - b.y) <= MAX_STEP
}

/** State of the combat. Allies do not count: the party itself must stand. */
export function combatOutcome(combat: Combat): CombatOutcome {
  const standing = combat.order.filter((c) => !isKnockedOut(c.character))
  if (!standing.some((c) => c.character.faction === 'party')) return 'defeat'
  if (!standing.some((c) => c.character.faction === 'enemy')) return 'victory'
  return 'ongoing'
}

/** Standing characters of the other side adjacent to `who`. */
export function adjacentEnemies(combat: Combat, who: Combatant): Combatant[] {
  return combat.order.filter(
    (c) => !sameSide(c, who) && !isKnockedOut(c.character) && isAdjacent(c.position, who.position),
  )
}

/** Standing characters of the same side adjacent to `who`. */
export function adjacentAllies(combat: Combat, who: Combatant): Combatant[] {
  return combat.order.filter(
    (c) =>
      c !== who &&
      sameSide(c, who) &&
      !isKnockedOut(c.character) &&
      isAdjacent(c.position, who.position),
  )
}

/**
 * Where the current character can end a move now, by stand key
 * (`standKey`): within the movement it has left this turn. Empty when
 * none is left. See {@link reachableBy}.
 */
export function reachable(combat: Combat): Map<string, MoveOption> {
  const mover = currentCombatant(combat)
  return reachableBy(combat, mover, mover.movementLeft)
}

/**
 * Where `mover` can go in `steps` cells, by stand key (`standKey`):
 * {@link reachable} for any character, to show what one could do on its
 * turn (`steps` = {@link MOVEMENT}).
 *
 * Each step of the walk area costs 1 (diagonals included). A move goes
 * through characters of its side and through knocked out ones, not
 * through standing enemies, and never ends on an occupied stand. Among
 * the paths to a stand, the one provoking the fewest attacks of
 * opportunity is kept, then the shortest.
 */
export function reachableBy(
  combat: Combat,
  mover: Combatant,
  steps: number,
): Map<string, MoveOption> {
  const out = new Map<string, MoveOption>()
  if (steps <= 0 || isKnockedOut(mover.character)) return out

  const occupants = new Map<string, Combatant>()
  for (const c of combat.order) if (c !== mover) occupants.set(standKey(c.position), c)
  const threats = opportunityThreats(combat, mover)
  const provokedBy = (from: Stand, to: Stand): number =>
    threats.filter((t) => leavesReach(t, from, to)).length

  interface Node {
    stand: Stand
    provokes: number
    parent: Node | null
  }
  const start: Node = { stand: mover.position, provokes: 0, parent: null }
  // Best way found to each stand: fewest provoked attacks, then fewest steps
  // (layers are visited by increasing number of steps).
  const best = new Map<string, Node>([[standKey(start.stand), start]])
  let layer: Node[] = [start]
  for (let step = 1; step <= steps && layer.length > 0; step++) {
    const next = new Map<string, Node>()
    for (const node of layer) {
      for (const { stand } of combat.area.neighbours(node.stand)) {
        const key = standKey(stand)
        const occupant = occupants.get(key)
        if (occupant && !sameSide(occupant, mover) && !isKnockedOut(occupant.character)) continue
        const provokes = node.provokes + provokedBy(node.stand, stand)
        // A way with fewer steps and no more attacks is already known.
        if ((best.get(key)?.provokes ?? Infinity) <= provokes) continue
        if ((next.get(key)?.provokes ?? Infinity) <= provokes) continue
        next.set(key, { stand, provokes, parent: node })
      }
    }
    for (const [key, node] of next) best.set(key, node)
    layer = [...next.values()]
  }

  for (const [key, node] of best) {
    if (node === start || occupants.has(key)) continue
    const path: Stand[] = []
    for (let n: Node | null = node; n; n = n.parent) path.push(n.stand)
    out.set(key, { stand: node.stand, path: path.reverse(), provokes: node.provokes })
  }
  return out
}

/**
 * Move the current character to a stand of {@link reachable}. The cells
 * of the planned path are taken from its movement of the turn; it can
 * move again with what is left.
 *
 * Each step leaving the reach of a standing enemy (adjacent before the
 * step, not after) triggers that enemy's basic attack, when it is a melee
 * one and the enemy has not made its attack of opportunity of this turn.
 * Nothing is triggered after the Disengage action. A character knocked
 * out on the way stops there.
 *
 * @throws CombatError when the stand is out of reach of the movement left.
 */
export function move(combat: Combat, to: Stand): MoveResult {
  const mover = actor(combat)
  const option = reachable(combat).get(standKey(to))
  if (!option) throw new CombatError('Stand out of reach')
  mover.movementLeft -= option.path.length - 1

  const occupied = new Set(combat.order.filter((c) => c !== mover).map((c) => standKey(c.position)))
  const walked: Stand[] = [mover.position]
  let here = mover.position
  const opportunityAttacks: AbilityResult[] = []
  for (const next of option.path.slice(1)) {
    for (const threat of opportunityThreats(combat, mover)) {
      if (!leavesReach(threat, here, next)) continue
      threat.opportunityUsed = true
      opportunityAttacks.push(
        resolve(combat, threat, basicAttack(weaponOf(threat.character)), mover),
      )
      if (isKnockedOut(mover.character)) break
    }
    if (isKnockedOut(mover.character)) break
    walked.push(next)
    here = next
  }
  // Knocked out while crossing somebody's stand: fall on the last free one.
  while (walked.length > 1 && occupied.has(standKey(here))) {
    walked.pop()
    here = walked[walked.length - 1] ?? mover.position
  }
  mover.position = here
  return { path: walked, opportunityAttacks }
}

/**
 * Characters the user can aim an ability at, now. Empty when a condition
 * of the ability does not hold.
 *
 * - `self`: the user;
 * - `enemy`: standing characters of the other side in range;
 * - `ally`: other characters of its side in range, knocked out ones too
 *   when the ability heals (it gets them back up).
 *
 * Range 1 is adjacency ({@link isAdjacent}); a longer range is the
 * horizontal distance in cells, diagonals counting 1, longer from above
 * and cut by terrain on the line of sight ({@link aim}).
 *
 * @throws CombatError for a `cell` target or a radius: areas are not handled yet.
 */
export function abilityTargets(
  combat: Combat,
  user: Combatant,
  ability: ActiveAbility,
): Combatant[] {
  if (ability.target === 'cell' || ability.radius > 0) {
    throw new CombatError('Area abilities are not handled yet')
  }
  if (!conditionsHold(combat, user, ability)) return []
  if (ability.target === 'self') return [user]
  const heals = ability.effects.some((e) => e.type === 'heal')
  return combat.order.filter((c) => {
    if (c === user) return false
    if (ability.target === 'enemy') {
      if (sameSide(c, user) || isKnockedOut(c.character)) return false
    } else if (!sameSide(c, user) || (!heals && isKnockedOut(c.character))) return false
    const reach = aim(combat, user, ability, c)
    return reach.inRange && !reach.blocked
  })
}

/** True when every condition of an ability holds for `user` now. */
export function conditionsHold(combat: Combat, user: Combatant, ability: ActiveAbility): boolean {
  const enemies = adjacentEnemies(combat, user).length > 0
  return ability.conditions.every((condition) => {
    if (condition === 'adjacentEnemy') return enemies
    if (condition === 'noAdjacentEnemy') return !enemies
    return adjacentAllies(combat, user).length > 0
  })
}

/**
 * How `ability` used by `user` reaches `target`, where they stand now.
 *
 * - A melee ability (range 1 or less) reaches adjacent characters only.
 * - A ranged one reaches {@link Aim.range} cells: its own range plus 1
 *   per cell the user stands higher than the target
 *   ({@link LEVELS_PER_CELL} levels), up to {@link MAX_HEIGHT_RANGE}.
 *   Terrain on the line of sight (`lineOfSight.ts`) blocks it; a
 *   standing character on that line gives a disadvantage.
 * - Against the other side, a user at least one cell higher has an
 *   advantage, a helped user too; a defending target gives a
 *   disadvantage. Advantages and disadvantages cancel one for one.
 *
 * Conditions and costs of the ability are not looked at.
 */
export function aim(
  combat: Combat,
  user: Combatant,
  ability: ActiveAbility,
  target: Combatant,
): Aim {
  const from = user.position
  const to = target.position
  const distance = Math.max(Math.abs(from.x - to.x), Math.abs(from.z - to.z))
  const cellsHigher = Math.floor((from.y - to.y) / LEVELS_PER_CELL)
  const ranged = ability.range > 1
  const range = ranged
    ? ability.range + Math.min(MAX_HEIGHT_RANGE, Math.max(0, cellsHigher))
    : ability.range
  const opposed = !sameSide(user, target)
  const situations: Situation[] = []
  if (opposed && cellsHigher >= 1) situations.push('higher')
  if (user.helped) situations.push('helped')
  if (opposed && target.defending) situations.push('defending')
  let blocked = false
  if (ranged && user !== target) {
    const line = sightLine(combat.area.map, from, to)
    blocked = !line.clear
    const screened = combat.order.some(
      (c) =>
        c !== user &&
        c !== target &&
        !isKnockedOut(c.character) &&
        line.voxels.some(
          (v) =>
            v.x === c.position.x &&
            v.z === c.position.z &&
            v.y > c.position.y &&
            v.y <= c.position.y + CLEARANCE,
        ),
    )
    if (screened) situations.push('screened')
  }
  const advantages = situations.filter((s) => s === 'higher' || s === 'helped').length
  return {
    distance,
    range,
    inRange: ranged ? distance <= range : isAdjacent(from, to),
    blocked,
    situations,
    mode: rollMode(advantages, situations.length - advantages),
  }
}

/**
 * Action: the current character uses an ability on a target of
 * {@link abilityTargets}. Pays the cost, rolls the check if any and
 * applies the effects on a success.
 *
 * @throws CombatError when the action is used, the cost cannot be paid or the target is not valid.
 */
export function useAbility(
  combat: Combat,
  ability: ActiveAbility,
  target: Combatant,
): AbilityResult {
  const user = takeAction(combat, () => {
    const who = currentCombatant(combat)
    if (!canPay(who.character, ability, who.uses[ability.id] ?? 0)) {
      throw new CombatError(`Cannot pay ${ability.id}`)
    }
    if (!abilityTargets(combat, who, ability).includes(target)) {
      throw new CombatError(`Invalid target for ${ability.id}`)
    }
  })
  if (ability.cost.type === 'mp') user.character.mp -= ability.cost.amount
  if (ability.cost.type === 'perCombat') user.uses[ability.id] = (user.uses[ability.id] ?? 0) + 1
  return resolve(combat, user, ability, target)
}

/** True when the current character can take the Help action on `ally`. */
export function canHelp(combat: Combat, ally: Combatant): boolean {
  const who = currentCombatant(combat)
  return !who.acted && !isKnockedOut(who.character) && adjacentAllies(combat, who).includes(ally)
}

/**
 * Action: help an adjacent ally, whose next check has advantage.
 *
 * @throws CombatError when the action is used or the ally is not adjacent.
 */
export function help(combat: Combat, ally: Combatant): void {
  takeAction(combat, () => {
    if (!adjacentAllies(combat, currentCombatant(combat)).includes(ally)) {
      throw new CombatError('No such adjacent ally')
    }
  })
  ally.helped = true
}

/**
 * Action: defend. Checks of the other side against the character have
 * disadvantage until its next turn.
 *
 * @throws CombatError when the action is used.
 */
export function defend(combat: Combat): void {
  takeAction(combat).defending = true
}

/** True when the current character can take the Disengage action: an enemy is adjacent. */
export function canDisengage(combat: Combat): boolean {
  const who = currentCombatant(combat)
  return !who.acted && !isKnockedOut(who.character) && adjacentEnemies(combat, who).length > 0
}

/**
 * Action: disengage. The moves made after it this turn provoke no attack
 * of opportunity (take it before moving away).
 *
 * @throws CombatError when the action is used or no enemy is adjacent.
 */
export function disengage(combat: Combat): void {
  takeAction(combat, () => {
    if (adjacentEnemies(combat, currentCombatant(combat)).length === 0) {
      throw new CombatError('No adjacent enemy to disengage from')
    }
  }).disengaged = true
}

/**
 * End the turn of the current character and begin the next standing
 * one's. Does nothing more than closing the turn once the combat is over.
 */
export function endTurn(combat: Combat): void {
  const ending = currentCombatant(combat)
  ending.statuses = ending.statuses
    .map((s) => ({ ...s, turns: s.turns - 1 }))
    .filter((s) => s.turns > 0)
  if (combatOutcome(combat) !== 'ongoing') return
  do {
    combat.turnIndex = (combat.turnIndex + 1) % combat.order.length
    if (combat.turnIndex === 0) combat.round++
  } while (isKnockedOut(currentCombatant(combat).character))
  const next = currentCombatant(combat)
  next.movementLeft = MOVEMENT
  next.acted = false
  next.disengaged = false
  next.defending = false
  // One attack of opportunity per character and per turn played.
  for (const c of combat.order) c.opportunityUsed = false
}

/**
 * After a victory: every knocked out party member gets back up with a
 * third of its maximum hit points (rounded up). Returns them.
 */
export function recoverAfterVictory(combat: Combat): Combatant[] {
  const down = combat.order.filter(
    (c) => c.character.faction === 'party' && isKnockedOut(c.character),
  )
  for (const c of down) c.character.hp = Math.ceil(maxHp(c.character) / 3)
  return down
}

/** The current character, which must be standing. */
function actor(combat: Combat): Combatant {
  const who = currentCombatant(combat)
  if (isKnockedOut(who.character)) throw new CombatError('The current character is knocked out')
  return who
}

/** Spend the action of the turn, after `validate` (which throws to refuse it). */
function takeAction(combat: Combat, validate?: () => void): Combatant {
  const who = actor(combat)
  if (who.acted) throw new CombatError('Action already used this turn')
  validate?.()
  who.acted = true
  return who
}

/** Enemies able to make an attack of opportunity on `mover` this turn. */
function opportunityThreats(combat: Combat, mover: Combatant): Combatant[] {
  if (mover.disengaged) return []
  return combat.order.filter(
    (c) =>
      !sameSide(c, mover) &&
      !isKnockedOut(c.character) &&
      !c.opportunityUsed &&
      // A ranged basic attack cannot be used with an enemy adjacent.
      weaponOf(c.character).range <= 1,
  )
}

/** True when the step `from` -> `to` leaves the reach of `threat`. */
function leavesReach(threat: Combatant, from: Stand, to: Stand): boolean {
  return isAdjacent(threat.position, from) && !isAdjacent(threat.position, to)
}

/** Roll the check of an ability and apply its effects; costs and turn state are the caller's. */
function resolve(
  combat: Combat,
  user: Combatant,
  ability: ActiveAbility,
  target: Combatant,
): AbilityResult {
  const result: AbilityResult = {
    user,
    target,
    ability,
    check: null,
    situations: [],
    mode: 'normal',
    damage: 0,
    healed: 0,
    statuses: [],
    knockedOut: false,
  }
  if (ability.check) {
    const { attribute, versus } = ability.check
    const { situations, mode } = aim(combat, user, ability, target)
    result.situations = situations
    result.mode = mode
    user.helped = false
    const targetValue =
      versus === 'defense' ? defense(target.character) : resistance(target.character, versus)
    result.check = rollCheck(combat.rng, checkBonus(user.character, attribute), targetValue, mode)
    if (!result.check.success) return result
  }
  const critical = result.check?.critical ?? false
  const sheet = target.character
  for (const effect of ability.effects) {
    if (effect.type === 'status') {
      const current = target.statuses.find((s) => s.status === effect.status)
      if (current) current.turns = Math.max(current.turns, effect.turns)
      else target.statuses.push({ status: effect.status, turns: effect.turns })
      result.statuses.push(effect.status)
      continue
    }
    const modifier = effect.attribute ? user.character.attributes[effect.attribute] : 0
    const amount = rollDice(combat.rng, effect.formula, modifier, critical)
    if (effect.type === 'damage') {
      const lost = Math.min(sheet.hp, amount)
      sheet.hp -= lost
      result.damage += lost
    } else {
      const gained = Math.min(maxHp(sheet) - sheet.hp, amount)
      sheet.hp += gained
      result.healed += gained
    }
  }
  result.knockedOut = result.damage > 0 && isKnockedOut(sheet)
  return result
}
