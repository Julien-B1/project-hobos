/**
 * The combat prototype's encounter: a fighter and a wizard of the player
 * against two goblins, on the arena map (`?map=arena`).
 *
 * Layer: app. Content only: who fights, where, with which model and
 * animation clips. The numbers are placeholders for the prototype.
 */
import type { Stand } from '@/core/navigation/walkArea'
import type { ActiveAbility } from '@/core/rules/ability'
import { createCharacter, type Character } from '@/core/rules/character'
import type { CharacterModelId } from '@/app/config'

/** Library clips a unit plays in combat. */
export interface UnitClips {
  /** Its melee attack. */
  readonly attack: string
  /**
   * When the blow of the attack clip lands, as a share of its duration
   * (0 to 1): the target reacts and the damage shows at that moment.
   */
  readonly impact: number
  /** The same for its ranged abilities, when it has a clip for them. */
  readonly ranged?: { readonly attack: string; readonly impact: number }
  /** Taking a hit. */
  readonly hit: string
  /** Knocked out (held on its last frame). */
  readonly defeat: string
}

/** One character of an encounter. */
export interface EncounterUnit {
  readonly character: Character
  /** Where it starts (voxel coordinates of the surface voxel under the feet). */
  readonly position: Stand
  /** Model drawn for it. */
  readonly model: CharacterModelId
  readonly clips: UnitClips
}

/** Clips of a character fighting with a sword. */
const SWORD_CLIPS: UnitClips = {
  attack: 'sword_slash',
  // sword_slash: the cut lands on frame 14 of 38.
  impact: 0.37,
  hit: 'sword_hit',
  defeat: 'sword_defeat',
}

/** Clips of a character fighting with a staff, and casting with it. */
const STAFF_CLIPS: UnitClips = {
  attack: 'staff_strike',
  // Not measured on the clip yet.
  impact: 0.45,
  // staff_cast: the incantation ends 2.625 s into the 3.33 s of the clip.
  ranged: { attack: 'staff_cast', impact: 0.79 },
  hit: 'staff_hit',
  defeat: 'staff_defeat',
}

/**
 * The wizard's ranged attack. A placeholder: free for now, where a spell
 * costs mana points (the HUD does not show them yet).
 */
const ARCANE_BOLT: ActiveAbility = {
  kind: 'active',
  id: 'arcane-bolt',
  name: 'Arcane bolt',
  description: 'A bolt of force thrown at an enemy in sight.',
  target: 'enemy',
  range: 6,
  radius: 0,
  conditions: ['noAdjacentEnemy'],
  check: { attribute: 'spi', versus: 'defense' },
  effects: [{ type: 'damage', formula: { count: 1, sides: 6 }, attribute: 'spi' }],
  cost: { type: 'free' },
}

/** The abilities the characters of the encounter can know, by id. */
export const POC_ABILITIES: Readonly<Record<string, ActiveAbility>> = {
  [ARCANE_BOLT.id]: ARCANE_BOLT,
}

/** A goblin of the encounter. */
function goblin(id: string, name: string, position: Stand): EncounterUnit {
  return {
    character: createCharacter({
      id,
      name,
      classId: 'goblin',
      faction: 'enemy',
      level: 2,
      attributes: { str: 1, agi: 2, con: 1, spi: 0 },
      weapon: { name: 'Scimitar', damage: { count: 1, sides: 6 }, attribute: 'str', range: 1 },
      armor: null,
      abilities: [],
    }),
    position,
    model: 'goblin',
    clips: SWORD_CLIPS,
  }
}

/**
 * A fresh encounter (new characters at full hit points) on the arena map
 * (`core/generators/arenaMap.ts`, floor at level 0): the party west of
 * the wall, next to the hill, the goblins east of it.
 */
export function createPocEncounter(): EncounterUnit[] {
  return [
    {
      character: createCharacter({
        id: 'fighter',
        name: 'Fighter',
        classId: 'fighter',
        faction: 'party',
        // Level 2 on both sides so the fight lasts a few rounds.
        level: 2,
        attributes: { str: 3, agi: 1, con: 2, spi: 0 },
        weapon: { name: 'Sword', damage: { count: 1, sides: 8 }, attribute: 'str', range: 1 },
        armor: { name: 'Chain shirt', defense: 2 },
        abilities: [],
      }),
      position: { x: 4, y: 0, z: 7 },
      model: 'fighter',
      clips: SWORD_CLIPS,
    },
    {
      character: createCharacter({
        id: 'wizard',
        name: 'Wizard',
        classId: 'wizard',
        faction: 'party',
        level: 2,
        attributes: { str: 0, agi: 1, con: 1, spi: 3 },
        weapon: { name: 'Staff', damage: { count: 1, sides: 6 }, attribute: 'str', range: 1 },
        armor: null,
        // Its ranged attack: it shows range, height and line of sight.
        abilities: [ARCANE_BOLT.id],
      }),
      position: { x: 2, y: 0, z: 8 },
      model: 'wizard',
      clips: STAFF_CLIPS,
    },
    goblin('goblin-a', 'Goblin A', { x: 12, y: 0, z: 5 }),
    goblin('goblin-b', 'Goblin B', { x: 12, y: 0, z: 9 }),
  ]
}
