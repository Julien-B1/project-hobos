# Gameplay

Rules of the game, as decided by the owner (2026-12-04). A simplified d20
system: the feel of D&D without its bookkeeping. Structure of a run
inspired by _Slay the Spire_ and _The Binding of Isaac_.

There is nothing outside combat: one map is one combat (door, monster,
treasure).

> Numbers on this page are first values, to be tuned by play tests.
> Implementation state is at the [end of the page](#implementation-state).

## Run

A run is a sequence of loops. One loop is four maps:

1. base combat;
2. base combat;
3. safe place: shop and healing, both paid with treasure;
4. boss, alone or with minions.

- A run is **4 loops**: 16 maps.
- The party is **3 characters**, each of a class picked among the unlocked
  ones; the same class can be taken several times.
- The whole party shares one level: 1 at the start, +1 after each boss.
  There are no experience points. Levels 1 to 4 are played (three level
  ups; the run ends on the fourth boss).
- Enemy groups are built from a budget matching the party's level.
- Hit points, mana points and knock-outs carry over from one map to the
  next. Nothing is restored for free.
- A character knocked out when a combat is won gets back up with a third
  of its maximum hit points.
- **Defeat**: the three characters are knocked out. The run is lost and a
  new one starts from the beginning.
- A run is one **seed**: map order, enemy groups, reward draws and dice
  all come from it.

### Rewards

- After each combat: treasure, and **one relic among three**.
- After each boss: a **level up**. Each character picks one of four
  options: one of three abilities drawn from its class list (active or
  passive), or +1 to an attribute of its choice (always offered).

Draws are per character, not per class: two characters of the same class
can grow apart.

### Relics

Passive effects for the whole party, without limit of number, that stack.
They are the source of synergies; there is no accessory slot.

### Progress between runs

Losing a run unlocks nothing by itself; feats done during runs unlock
**content**: classes, abilities and relics added to the draws. There are
no permanent power bonuses. Six classes are planned, some unlocked from
the start; their content is built step by step.

## Character sheet

One sheet for party members, allies and enemies.

- **Level**.
- **Four attributes**, stored as modifiers only (no scores):

  | Attribute          | Used for                                                         |
  | ------------------ | ---------------------------------------------------------------- |
  | STR (strength)     | melee hit and damage                                             |
  | AGI (agility)      | ranged hit and damage, defense, initiative                       |
  | CON (constitution) | hit points, resistance to physical statuses (poisoned, prone...) |
  | SPI (spirit)       | spell hit and effect, mana points, resistance to mental statuses |

- **Equipment**: one weapon (damage dice, attribute, range), one armour.
  No weapon: fists, 1d4.
- **Abilities** known.
- Enemies and allies also have a faction and, later, a behaviour and loot.

Consumables and treasure belong to the party, not to a character.

### Derived values

| Value       | Formula                           |
| ----------- | --------------------------------- |
| Level bonus | level / 2, rounded up             |
| Hit points  | (6 + CON) x level                 |
| Mana points | (2 + SPI) x level                 |
| Defense     | 10 + AGI + armour                 |
| Resistance  | 10 + CON or SPI + level bonus     |
| Initiative  | d20 + AGI, rolled once per combat |
| Movement    | 5 cells per turn                  |

## Resolution

One check for everything:

```
d20 + attribute + level bonus >= defense (or resistance) of the target
```

- The acting character always rolls, spells included. Nobody rolls a save.
- Natural 20: success, damage doubled. Natural 1: failure, nothing more.
- The only situational modifiers are **advantage** (two d20, keep the
  highest) and **disadvantage** (keep the lowest). They cancel one for
  one and never stack. No situational +1 or +2.

| Situation                                         | Effect       |
| ------------------------------------------------- | ------------ |
| Attacker higher than the target                   | advantage    |
| Helped by an ally                                 | advantage    |
| Target is defending                               | disadvantage |
| A character (ally or enemy) on the line of a shot | disadvantage |

## Turn

Characters act one by one in initiative order. A turn is **a movement and
one action**. The movement (5 cells) can be split into as many moves as
wanted, before and after the action, until it is used up. There is no
bonus action.

Actions:

- **Ability**: basic attack, class ability or spell.
- **Item**: use a consumable of the party.
- **Help**: an adjacent ally has advantage on its next roll.
- **Defend**: attacks against the character have disadvantage until its
  next turn.
- **Disengage**: the moves made after it this turn provoke no attack of
  opportunity.

**Attack of opportunity**: a step that leaves the reach of an enemy
(adjacent before the step, not after) triggers that enemy's basic attack,
when it is a melee one. Moving around an enemy while staying adjacent
triggers nothing. Once per enemy per turn. It is the only reaction of the
game. The path proposed for a move is the one provoking the fewest
attacks.

### Map rules

- **Adjacent** means the 8 neighbouring cells, at most 1 cell higher or
  lower (2 voxel levels); a diagonal step costs 1 cell like any other, but
  never cuts the corner of a wall or a cliff.
- **Occupied cells**: a move goes through characters of its side and
  through knocked out ones, not through standing enemies, and never ends
  on an occupied cell.
- **Climbing**: a move goes at most 1 cell up or down (2 voxel levels,
  `MAX_STEP` of `core/navigation/walkArea.ts`) at no extra cost; higher
  is blocked.
- **Ranged attacks** are forbidden with an enemy adjacent.
- **Height**: shooting from higher gives advantage and +1 range per cell
  of height difference (2 voxel levels), up to +3. Shooting from lower
  has no penalty.
- **Line of sight**: traced from cell to cell in 3D through the voxels.
  Terrain on the line forbids the shot; a character on it gives
  disadvantage. It applies to every ranged ability, spells included, not
  to melee. An area only needs a line of sight to its target cell.

As implemented (`core/rules/lineOfSight.ts`, `aim` of `combat.ts`):

- The line joins the eyes of the two characters (the third voxel above
  the ground they stand on, about 1.25 world unit up). It is the same
  both ways. A wall 1 cell high does not hide; one 2 cells high does.
- Any voxel but air and water stops the line, foliage included. A line
  passing exactly between two voxels touching by an edge is stopped only
  when both stop it.
- A standing character whose body the line crosses gives the
  disadvantage; a knocked out one does not.
- "Higher" means at least 1 cell (2 voxel levels) above the target. The
  advantage is given to every check against the other side, melee
  included (table of _Resolution_); the extra range to ranged abilities
  only.

### Zero hit points

The character is knocked out where it stands. An item or a spell can get
it back up.

## Abilities

One model for basic attacks, class abilities and spells:

- name, description;
- target: self, ally, enemy or cell (with a radius for areas);
- range in cells;
- conditions (enemy adjacent, no enemy adjacent, ally adjacent);
- check: attribute of the user against the defense or a resistance (none
  for heals and the like);
- effects with their formula: damage, heal, status for a number of turns;
- cost: free, mana points, or a number of uses per combat. There are no
  cooldowns counted in turns.

A **passive** ability has no target and no cost: its effect is permanent
or triggered by a condition.

Statuses (short list, each with a duration in turns): prone, poisoned,
slowed (physical); stunned, frightened (mental).

## Left for later

Content, not rules: the six classes and their ability lists, relics,
enemies and bosses, enemy budgets, shop and healing prices, the feats
that unlock content, the exact effect of each status.

## Implementation state

In `src/core/rules/` (pure TypeScript, unit-tested):

| Module           | Content                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rng.ts`         | seeded random stream (mulberry32), resumable from its state                                                                                                                           |
| `dice.ts`        | d20 check with advantage and disadvantage, damage formulas                                                                                                                            |
| `character.ts`   | sheet, weapon, armour, derived values                                                                                                                                                 |
| `ability.ts`     | ability model, basic attack from a weapon, cost check                                                                                                                                 |
| `combat.ts`      | initiative, turn (move and action), abilities on a target, range, height and line of sight (`aim`), Help, Defend, Disengage, attack of opportunity, outcome, recovery after a victory |
| `lineOfSight.ts` | line of sight between two stands through the voxels                                                                                                                                   |
| `enemyAi.ts`     | behaviour of a melee enemy: attack, or walk next to an opponent and attack, or approach                                                                                               |

### Combat prototype

`?map=arena` (or the map picker) starts a combat on a 16 x 16 grass map
with a wall 2 cells high (it hides) and a hill of two terraces (its top
is 2 cells up): a fighter and a wizard of the player against two goblins,
all level 2.

- The cells the current character can move to with the movement it has
  left are marked: blue, or orange when the way there provokes an attack
  of opportunity. Click one to move, as many times as the movement
  allows.
- Hovering a character marks with an "L" at each corner the cells it
  could move to (white for the party, red for an enemy).
- Click a goblin, or the Attack button, to attack it. The fighter needs
  it adjacent. The wizard throws its Arcane bolt (range 6, spirit; free
  for now, where a spell costs mana points) at a goblin in range and in
  sight, and strikes with its staff when a goblin is adjacent.
- With the cursor on a goblin, the line next to the buttons tells how the
  attack would reach it: out of range (distance and reach), no line of
  sight, or the roll (`advantage: higher ground`, `disadvantage:
character on the line`, `cancelled: ...`).
- Defend, Disengage and End turn are buttons.
- The goblins are played by `enemyAi.ts`. The log shows each roll
  (`d20 + bonus = total vs defense`), what changed it and the damage.
- When a blow lands (not when its clip ends), the damage pops over the
  target in red, or "MISS" in white, and rises as it fades; the target
  reacts and its hit points change at that moment.
- The combat tracker on the right lists the characters in the order they
  will play, the current one first, with hit points and, for the current
  one, the cells of movement left.
- `?seed=n` fixes the dice; "Fight again" rolls a new seed.

In the code: `app/combat/combatSession.ts` plays the rules on the engine
(walks, clips, marked cells) and publishes a view for
`components/CombatPanel.vue`; `app/combat/encounter.ts` holds the
characters, the abilities they know and, per attack clip, when its blow
lands (`impact`); the
engine drives several characters by id (`spawnActor`, `walkActor`,
`playActorClip`, `showCells`, `showCellCorners`, `wait`,
`actorScreenPoint`).

Not started: ranged enemies (the behaviour only fights in melee), a
projectile for ranged abilities, mana points in the prototype, areas, the
Item action, the Help action in the prototype, the effect of statuses
(they are only stored and counted down), passives and relics, run
structure, rewards, unlocks.
