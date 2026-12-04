/**
 * Character sheet and its derived values.
 *
 * Layer: core (pure TypeScript, unit-tested).
 *
 * One sheet for everybody: party members, allies and enemies. It holds a
 * level, four attributes stored as modifiers (there are no scores), the
 * equipment and the abilities; everything else is derived by the
 * functions below. Rules: wiki page _Gameplay_.
 *
 * The numbers here are first values, to be tuned by play tests.
 */
import type { DiceFormula } from './dice'

/**
 * The four attributes:
 * - `str` (strength): melee hit and damage;
 * - `agi` (agility): ranged hit and damage, defense, initiative;
 * - `con` (constitution): hit points, resistance to physical statuses;
 * - `spi` (spirit): spell hit and effect, mana points, resistance to mental statuses.
 */
export type Attribute = 'str' | 'agi' | 'con' | 'spi'

/** Every attribute, in display order. */
export const ATTRIBUTES: readonly Attribute[] = ['str', 'agi', 'con', 'spi']

/** Attribute modifiers (integers, usually -1 to +5). */
export type Attributes = Readonly<Record<Attribute, number>>

/** Side of a character in a combat. `party` are the player's characters. */
export type Faction = 'party' | 'ally' | 'enemy'

/** A weapon: what the basic attack rolls. */
export interface Weapon {
  name: string
  /** Damage dice; the weapon's attribute is added to it. */
  damage: DiceFormula
  /** Attribute of the hit and of the damage. */
  attribute: 'str' | 'agi'
  /** Reach in cells. 1 is melee (the 8 neighbouring cells); more is ranged. */
  range: number
}

/** A piece of armour. */
export interface Armor {
  name: string
  /** Added to the defense. */
  defense: number
}

/** Fists and feet: the weapon of a character holding none. */
export const UNARMED: Weapon = {
  name: 'Unarmed',
  damage: { count: 1, sides: 4 },
  attribute: 'str',
  range: 1,
}

/** Cells a character moves in one turn. */
export const MOVEMENT = 5

/** A character: the sheet plus its current hit and mana points. */
export interface Character {
  /** Unique in a combat. */
  id: string
  name: string
  /** Class of the character (the classes are data, defined later). */
  classId: string
  faction: Faction
  /** 1 or more. The whole party shares its level. */
  level: number
  attributes: Attributes
  /** `null`: fights {@link UNARMED}. */
  weapon: Weapon | null
  armor: Armor | null
  /** Ids of the abilities known, besides the basic attack (see `ability.ts`). */
  abilities: string[]
  /** Current hit points, 0 to {@link maxHp}. 0 is knocked out. */
  hp: number
  /** Current mana points, 0 to {@link maxMp}. */
  mp: number
}

/** A character without its current points: what {@link createCharacter} takes. */
export type CharacterSheet = Omit<Character, 'hp' | 'mp'>

/**
 * Build a character at full hit and mana points.
 *
 * @throws RangeError when the level is not an integer of 1 or more.
 */
export function createCharacter(sheet: CharacterSheet): Character {
  if (!Number.isInteger(sheet.level) || sheet.level < 1) {
    throw new RangeError(`Bad level: ${sheet.level}`)
  }
  return { ...sheet, abilities: [...sheet.abilities], hp: maxHp(sheet), mp: maxMp(sheet) }
}

/** Bonus added to every check of a character: half its level, rounded up. */
export function levelBonus(level: number): number {
  return Math.ceil(level / 2)
}

/** Maximum hit points: `(6 + con) x level`, at least 1 per level. */
export function maxHp(character: CharacterSheet): number {
  return Math.max(1, 6 + character.attributes.con) * character.level
}

/** Maximum mana points: `(2 + spi) x level`, never below 0. */
export function maxMp(character: CharacterSheet): number {
  return Math.max(0, 2 + character.attributes.spi) * character.level
}

/** Defense, the target of attacks: `10 + agi + armour`. */
export function defense(character: CharacterSheet): number {
  return 10 + character.attributes.agi + (character.armor?.defense ?? 0)
}

/**
 * Resistance, the target of statuses: `10 + attribute + level bonus`,
 * with `con` against physical statuses and `spi` against mental ones.
 */
export function resistance(character: CharacterSheet, attribute: 'con' | 'spi'): number {
  return 10 + character.attributes[attribute] + levelBonus(character.level)
}

/** Bonus of a check made with an attribute: `attribute + level bonus`. */
export function checkBonus(character: CharacterSheet, attribute: Attribute): number {
  return character.attributes[attribute] + levelBonus(character.level)
}

/** Bonus of the initiative roll (d20, once per combat): `agi`. */
export function initiativeBonus(character: CharacterSheet): number {
  return character.attributes.agi
}

/** Weapon in hand, {@link UNARMED} when there is none. */
export function weaponOf(character: CharacterSheet): Weapon {
  return character.weapon ?? UNARMED
}

/** True at 0 hit points. */
export function isKnockedOut(character: Character): boolean {
  return character.hp <= 0
}
