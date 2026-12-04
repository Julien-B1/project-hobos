/**
 * Abilities: the single model behind basic attacks, class abilities and
 * spells.
 *
 * Layer: core (pure TypeScript, unit-tested).
 *
 * An active ability is data: who it targets and how far, when it can be
 * used, the check it rolls, its effects and its cost. A basic attack is
 * the free ability built from the weapon in hand ({@link basicAttack}).
 * Spells cost mana points; the other limited abilities have a number of
 * uses per combat (there is no cooldown counted in turns).
 *
 * This module only describes abilities and answers what a character can
 * pay; resolving one on the map (range, line of sight, height) belongs to
 * the combat turn. Rules: wiki page _Gameplay_.
 */
import type { Attribute, Character, Weapon } from './character'
import type { DiceFormula } from './dice'

/**
 * Statuses an ability can inflict. Physical ones are resisted with `con`,
 * mental ones with `spi`.
 */
export type StatusId = 'prone' | 'poisoned' | 'slowed' | 'stunned' | 'frightened'

/**
 * What an ability aims at: the user, another character of its side, a
 * character of the other side, or a cell of the map (areas).
 */
export type AbilityTarget = 'self' | 'ally' | 'enemy' | 'cell'

/**
 * A situation required to use an ability:
 * - `adjacentEnemy`: an enemy stands in one of the 8 neighbouring cells;
 * - `noAdjacentEnemy`: none does (ranged attacks);
 * - `adjacentAlly`: an ally stands in one of the 8 neighbouring cells.
 */
export type AbilityCondition = 'adjacentEnemy' | 'noAdjacentEnemy' | 'adjacentAlly'

/** One effect of an ability on each character it reaches. */
export type AbilityEffect =
  | {
      type: 'damage'
      formula: DiceFormula
      /** Attribute of the user added to the amount. */
      attribute?: Attribute
    }
  | {
      type: 'heal'
      formula: DiceFormula
      /** Attribute of the user added to the amount. */
      attribute?: Attribute
    }
  | {
      type: 'status'
      status: StatusId
      /** Duration in turns of the character that has it. */
      turns: number
    }

/** What using an ability costs. */
export type AbilityCost =
  | { type: 'free' }
  | { type: 'mp'; amount: number }
  | {
      type: 'perCombat'
      /** Uses allowed in one combat. */
      uses: number
    }

/** The d20 check of an ability, rolled by its user. */
export interface AbilityCheck {
  /** Attribute of the user added to the d20, with its level bonus. */
  attribute: Attribute
  /** What the target opposes: its defense, or its resistance with `con` or `spi`. */
  versus: 'defense' | 'con' | 'spi'
}

/** An ability used as the action of a turn. */
export interface ActiveAbility {
  kind: 'active'
  /** Unique among the abilities. */
  id: string
  name: string
  description: string
  target: AbilityTarget
  /** Reach in cells: 0 for `self`, 1 for melee (the 8 neighbouring cells), more for ranged. */
  range: number
  /** Radius in cells of the area around the target; 0 reaches the target alone. */
  radius: number
  /** Every one must hold to use the ability. */
  conditions: AbilityCondition[]
  /** `null`: no roll, the effects always apply (heals, buffs). */
  check: AbilityCheck | null
  /** Applied on a successful check, in order. */
  effects: AbilityEffect[]
  cost: AbilityCost
}

/**
 * An ability that is always on. Its effect is only described for now:
 * what a passive can change is defined with the combat turn.
 */
export interface PassiveAbility {
  kind: 'passive'
  /** Unique among the abilities. */
  id: string
  name: string
  description: string
}

/** Any ability a character can know. */
export type Ability = ActiveAbility | PassiveAbility

/** Id of every basic attack. */
export const BASIC_ATTACK_ID = 'basic-attack'

/**
 * The basic attack of a weapon: free, against the defense, damage of the
 * weapon plus its attribute. A melee weapon (range 1) needs an adjacent
 * enemy; a ranged one cannot be used with an enemy adjacent.
 */
export function basicAttack(weapon: Weapon): ActiveAbility {
  const melee = weapon.range <= 1
  return {
    kind: 'active',
    id: BASIC_ATTACK_ID,
    name: weapon.name,
    description: melee ? 'Melee attack.' : 'Ranged attack.',
    target: 'enemy',
    range: weapon.range,
    radius: 0,
    conditions: [melee ? 'adjacentEnemy' : 'noAdjacentEnemy'],
    check: { attribute: weapon.attribute, versus: 'defense' },
    effects: [{ type: 'damage', formula: weapon.damage, attribute: weapon.attribute }],
    cost: { type: 'free' },
  }
}

/**
 * True when the character can pay the cost of an ability.
 *
 * @param usesThisCombat times the character already used it in this combat.
 */
export function canPay(character: Character, ability: ActiveAbility, usesThisCombat = 0): boolean {
  switch (ability.cost.type) {
    case 'free':
      return true
    case 'mp':
      return character.mp >= ability.cost.amount
    case 'perCombat':
      return usesThisCombat < ability.cost.uses
  }
}
