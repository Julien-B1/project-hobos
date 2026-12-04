/**
 * The combat prototype's encounter: one fighter of the player against one
 * goblin, on the arena map (`?map=arena`).
 *
 * Layer: app. Content only: who fights, where, with which model and
 * animation clips. The numbers are placeholders for the prototype.
 */
import type { Stand } from '@/core/navigation/walkArea'
import { createCharacter, type Character } from '@/core/rules/character'
import type { CharacterModelId } from '@/app/config'

/** Library clips a unit plays in combat. */
export interface UnitClips {
  /** Its basic attack. */
  readonly attack: string
  /**
   * When the blow of the attack clip lands, as a share of its duration
   * (0 to 1): the target reacts and the damage shows at that moment.
   */
  readonly impact: number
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

/** Both units fight with a sword and play the sword clips of the library. */
const SWORD_CLIPS: UnitClips = {
  attack: 'sword_slash',
  // sword_slash: the cut lands on frame 14 of 38.
  impact: 0.37,
  hit: 'sword_hit',
  defeat: 'sword_defeat',
}

/** A fresh encounter (new characters at full hit points). The arena floor is at level 0. */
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
      position: { x: 4, y: 0, z: 8 },
      model: 'fighter',
      clips: SWORD_CLIPS,
    },
    {
      character: createCharacter({
        id: 'goblin',
        name: 'Goblin',
        classId: 'goblin',
        faction: 'enemy',
        level: 2,
        attributes: { str: 1, agi: 2, con: 1, spi: 0 },
        weapon: { name: 'Scimitar', damage: { count: 1, sides: 6 }, attribute: 'str', range: 1 },
        armor: null,
        abilities: [],
      }),
      position: { x: 11, y: 0, z: 8 },
      model: 'goblin',
      clips: SWORD_CLIPS,
    },
  ]
}
