/**
 * Combat session: plays a combat of the core rules on the screen.
 *
 * Layer: app. It is the only place that changes the combat in response to
 * the player: it calls the rules (`core/rules/combat.ts`), shows each
 * result on a {@link CombatStage} (the engine: walks, clips, marked
 * cells), one after the other, and publishes a {@link CombatView} for the
 * HUD. The player controls the `party` characters; the others are played
 * by `planEnemyTurn`.
 *
 * Inputs are ignored while something is being shown (`busy`), when it is
 * not the player's turn and once the combat is over. Hovering a character
 * always works: it shows where that character could go and, for an
 * opponent on the player's turn, how the attack would reach it (range,
 * line of sight, advantage: `CombatView.hint`).
 *
 * The rules resolve an attack at once; the screen follows the blow: the
 * target's reaction, the number over its head and its hit point bar all
 * change when the attack clip lands (`UnitClips.impact`), not when it
 * ends.
 */
import type { Stand } from '@/core/navigation/walkArea'
import { standKey } from '@/core/navigation/walkArea'
import { basicAttack, type ActiveAbility } from '@/core/rules/ability'
import {
  MOVEMENT,
  defense,
  isKnockedOut,
  maxHp,
  weaponOf,
  type Faction,
} from '@/core/rules/character'
import {
  abilityTargets,
  aim,
  canDisengage,
  combatOutcome,
  conditionsHold,
  currentCombatant,
  defend,
  disengage,
  endTurn,
  move,
  reachable,
  reachableBy,
  sameSide,
  useAbility,
  type AbilityResult,
  type Combat,
  type CombatOutcome,
  type Combatant,
  type Situation,
} from '@/core/rules/combat'
import type { RollMode } from '@/core/rules/dice'
import { planEnemyTurn } from '@/core/rules/enemyAi'
import type { UnitClips } from './encounter'

/** Colour of a cell the character can move to (sRGB hex). */
export const MOVE_COLOR = 0x4aa8ff
/** Colour of a reachable cell whose path provokes an attack of opportunity. */
export const DANGER_COLOR = 0xff8a3c

/** Colours of the corner marks of a hovered character, by side. */
export const REACH_COLOR: Readonly<Record<'party' | 'other', number>> = {
  party: 0xffffff,
  other: 0xff5a4a,
}

/** What a number or word popping over a character says. */
export type PopupKind = 'damage' | 'critical' | 'miss'

/** Lines kept in the log. */
const LOG_LINES = 8

/** Where a combat is shown. Implemented with the engine by `GameCanvas`. */
export interface CombatStage {
  /** Walk a character along stands (the first is where it is); resolves on arrival. */
  walk(id: string, path: readonly Stand[]): Promise<void>
  /** Play a clip on a character; resolves when it has ended. */
  play(id: string, clip: string): Promise<void>
  /** Turn a character towards a stand. */
  face(id: string, towards: Stand): void
  /** Point out whose turn it is (null: nobody). */
  setActive(id: string | null): void
  /** Mark cells on the ground; none clears the marks. */
  showCells(cells: readonly { readonly stand: Stand; readonly color: number }[]): void
  /** Mark cells by their corners, over the other marks; none clears them. */
  showReach(cells: readonly { readonly stand: Stand; readonly color: number }[]): void
  /** Duration of a clip on a character, in seconds; 0 when it cannot be played. */
  clipDuration(id: string, clip: string): number
  /** Resolves after `seconds` of the stage's time. */
  wait(seconds: number): Promise<void>
  /** Pop a number or a word over a character; it rises and fades by itself. */
  popup(id: string, text: string, kind: PopupKind): void
}

/** A character, for the HUD. */
export interface UnitView {
  readonly id: string
  readonly name: string
  readonly faction: Faction
  /** Hit points shown: they follow the blows on the screen, not the rules. */
  readonly hp: number
  readonly maxHp: number
  /** Cells of movement left this turn (the full movement when it is not its turn). */
  readonly movementLeft: number
  readonly movement: number
  readonly defending: boolean
  readonly knockedOut: boolean
  /** Its turn is being played. */
  readonly active: boolean
}

/** Snapshot of a combat for the HUD. Replaced, never mutated. */
export interface CombatView {
  readonly round: number
  readonly outcome: CombatOutcome
  /** The current character is the player's. */
  readonly playerTurn: boolean
  /** Something is being shown: inputs are ignored. */
  readonly busy: boolean
  /** Every character, in initiative order. */
  readonly units: readonly UnitView[]
  /**
   * Ids in the order they will play, the current character first;
   * knocked out characters last.
   */
  readonly turnOrder: readonly string[]
  /** What the player can do now. */
  readonly can: {
    readonly move: boolean
    readonly attack: boolean
    readonly defend: boolean
    readonly disengage: boolean
    readonly endTurn: boolean
  }
  /**
   * How the attack of the current character would reach the opponent
   * under the cursor (out of range, no line of sight, advantage...); null
   * when there is nothing to say.
   */
  readonly hint: string | null
  /** Latest events, oldest first. */
  readonly log: readonly string[]
}

/** One combat being played; see the module comment. */
export class CombatSession {
  private busy = false
  private log: string[] = []
  /** Hit points shown per character id (see the module comment). */
  private readonly shownHp = new Map<string, number>()
  /** Character whose reach is shown (hovered), or null. */
  private hovered: string | null = null

  /**
   * @param combat The combat, already started.
   * @param clips Combat clips of each character, by character id.
   * @param abilities The abilities the characters can know, by ability id.
   * @param onChange Called with a new view after every change.
   */
  constructor(
    private readonly combat: Combat,
    private readonly stage: CombatStage,
    private readonly clips: Readonly<Record<string, UnitClips>>,
    private readonly abilities: Readonly<Record<string, ActiveAbility>>,
    private readonly onChange: (view: CombatView) => void,
  ) {
    for (const c of combat.order) this.shownHp.set(c.character.id, c.character.hp)
  }

  /** Begin: face the opponents, announce the order, play the enemies' turns if they go first. */
  async start(): Promise<void> {
    for (const c of this.combat.order) {
      const foe = this.combat.order.find(
        (o) => (o.character.faction === 'enemy') !== (c.character.faction === 'enemy'),
      )
      if (foe) this.stage.face(c.character.id, foe.position)
    }
    const order = this.combat.order.map((c) => `${c.character.name} ${c.initiative}`).join(', ')
    this.say(`Initiative: ${order}`)
    await this.advance()
  }

  /** The player clicked a cell (voxel coordinates of its surface voxel): move there, or attack who stands there. */
  async clickCell(cell: Stand): Promise<void> {
    const occupant = this.combat.order.find(
      (c) => c.position.x === cell.x && c.position.z === cell.z && !isKnockedOut(c.character),
    )
    if (occupant) {
      await this.clickUnit(occupant.character.id)
      return
    }
    const stand = this.combat.area.nearestStand(cell.x, cell.y, cell.z)
    if (!stand) return
    await this.act(async () => {
      if (!reachable(this.combat).has(standKey(stand))) return
      await this.showMove(stand)
    })
  }

  /** The player clicked a character: attack it when it is a valid target. */
  async clickUnit(id: string): Promise<void> {
    await this.act(async () => {
      const target = this.attackTargets().find((c) => c.character.id === id)
      if (target) await this.showAttack(this.attackOn(target))
    })
  }

  /** Action: basic attack on the only target in reach (the weakest when several). */
  async attack(): Promise<void> {
    await this.act(async () => {
      const targets = this.attackTargets()
      const target = targets.reduce<Combatant | null>(
        (best, c) => (!best || c.character.hp < best.character.hp ? c : best),
        null,
      )
      if (target) await this.showAttack(this.attackOn(target))
    })
  }

  /**
   * The cursor is over a character (null: over none): mark with corners
   * the cells it could move to, with the movement it has left on its own
   * turn, with its whole movement otherwise. The hint of the view follows.
   */
  hoverUnit(id: string | null): void {
    if (id === this.hovered) return
    this.hovered = id
    this.showHoverReach()
    this.publish()
  }

  /** Action: defend. */
  async defend(): Promise<void> {
    await this.act(() => {
      const who = currentCombatant(this.combat)
      if (who.acted) return
      defend(this.combat)
      this.say(`${who.character.name} defends.`)
    })
  }

  /** Action: disengage. */
  async disengage(): Promise<void> {
    await this.act(() => {
      if (!canDisengage(this.combat)) return
      disengage(this.combat)
      this.say(`${currentCombatant(this.combat).character.name} disengages.`)
    })
  }

  /** End the player's turn; the enemies then play theirs. */
  async endTurn(): Promise<void> {
    await this.act(() => {
      endTurn(this.combat)
    })
  }

  /** The current view (also published on every change). */
  view(): CombatView {
    const combat = this.combat
    const current = currentCombatant(combat)
    const outcome = combatOutcome(combat)
    const free = this.playerTurn() && !this.busy
    const units = combat.order.map((c): UnitView => {
      const hp = this.shownHp.get(c.character.id) ?? c.character.hp
      return {
        id: c.character.id,
        name: c.character.name,
        faction: c.character.faction,
        hp,
        maxHp: maxHp(c.character),
        movementLeft: c === current ? c.movementLeft : MOVEMENT,
        movement: MOVEMENT,
        defending: c.defending,
        knockedOut: hp <= 0,
        active: c === current && outcome === 'ongoing',
      }
    })
    // From the current character on, wrapping around the initiative order.
    const upcoming = [...units.slice(combat.turnIndex), ...units.slice(0, combat.turnIndex)]
    return {
      round: combat.round,
      outcome,
      playerTurn: this.playerTurn(),
      busy: this.busy,
      units,
      turnOrder: [
        ...upcoming.filter((u) => !u.knockedOut),
        ...upcoming.filter((u) => u.knockedOut),
      ].map((u) => u.id),
      can: {
        move: free && current.movementLeft > 0,
        attack: free && !current.acted && this.attackTargets().length > 0,
        defend: free && !current.acted,
        disengage: free && current.movementLeft > 0 && canDisengage(combat),
        endTurn: free,
      },
      hint: this.aimHint(),
      log: this.log,
    }
  }

  /** See {@link CombatView.hint}. */
  private aimHint(): string | null {
    if (this.busy || !this.playerTurn()) return null
    const who = currentCombatant(this.combat)
    const target = this.combat.order.find((c) => c.character.id === this.hovered)
    if (who.acted || !target || sameSide(who, target) || isKnockedOut(target.character)) {
      return null
    }
    const ability = this.basic()
    const ranged = ability.range > 1
    const name = target.character.name
    const reach = aim(this.combat, who, ability, target)
    if (!reach.inRange) {
      return ranged
        ? `${ability.name}: ${name} is out of range (${reach.distance} cells, reach ${reach.range})`
        : `${ability.name}: ${name} is out of reach`
    }
    if (reach.blocked) return `${ability.name}: no line of sight to ${name}`
    return `${ability.name} on ${name}: ${describeMode(reach.mode, reach.situations) || 'normal roll'}`
  }

  /** Whether the player may act: the combat goes on and the current character is its own, standing. */
  private playerTurn(): boolean {
    const current = currentCombatant(this.combat)
    return (
      combatOutcome(this.combat) === 'ongoing' &&
      current.character.faction === 'party' &&
      !isKnockedOut(current.character)
    )
  }

  /** Run a player input, then whatever follows from it (enemy turns, end of the combat). */
  private async act(input: () => void | Promise<void>): Promise<void> {
    if (this.busy || !this.playerTurn()) return
    this.busy = true
    this.stage.showCells([])
    this.publish()
    try {
      await input()
    } finally {
      await this.advance()
    }
  }

  /**
   * Play every turn that is not the player's to decide (enemies, a
   * character knocked out during its own move), then hand over to the
   * player or close the combat.
   */
  private async advance(): Promise<void> {
    this.busy = true
    while (combatOutcome(this.combat) === 'ongoing' && !this.playerTurn()) {
      const current = currentCombatant(this.combat)
      this.stage.setActive(current.character.id)
      this.publish()
      if (!isKnockedOut(current.character)) await this.enemyTurn()
      if (combatOutcome(this.combat) === 'ongoing') endTurn(this.combat)
    }
    const outcome = combatOutcome(this.combat)
    if (outcome !== 'ongoing' && this.log[this.log.length - 1] !== END_LINE[outcome]) {
      this.say(END_LINE[outcome])
    }
    this.busy = false
    this.stage.setActive(outcome === 'ongoing' ? currentCombatant(this.combat).character.id : null)
    this.showReach()
    this.showHoverReach()
    this.publish()
  }

  /** Play the turn of the current character with the game's behaviour. */
  private async enemyTurn(): Promise<void> {
    const plan = planEnemyTurn(this.combat)
    if (plan.moveTo) await this.showMove(plan.moveTo)
    const self = currentCombatant(this.combat)
    if (!plan.attack || isKnockedOut(self.character) || self.acted) return
    if (this.attackTargets().includes(plan.attack))
      await this.showAttack(this.attackOn(plan.attack))
  }

  /**
   * The attack of the current character, now: the first of its known
   * abilities aimed at an enemy whose conditions hold, else its basic
   * attack. A character with a ranged ability and a melee weapon thus
   * shoots from afar and strikes when an enemy is adjacent.
   */
  private basic(): ActiveAbility {
    const who = currentCombatant(this.combat)
    const known = who.character.abilities.flatMap((id) => {
      const ability = this.abilities[id]
      return ability?.target === 'enemy' && ability.radius === 0 ? [ability] : []
    })
    return (
      known.find((ability) => conditionsHold(this.combat, who, ability)) ??
      basicAttack(weaponOf(who.character))
    )
  }

  /** Who the current character can hit with its basic attack now. */
  private attackTargets(): Combatant[] {
    const who = currentCombatant(this.combat)
    if (who.acted || isKnockedOut(who.character)) return []
    return abilityTargets(this.combat, who, this.basic())
  }

  /** Resolve the basic attack of the current character on `target`. */
  private attackOn(target: Combatant): AbilityResult {
    return useAbility(this.combat, this.basic(), target)
  }

  /** Resolve and show the move of the current character to `to`. */
  private async showMove(to: Stand): Promise<void> {
    const mover = currentCombatant(this.combat)
    const result = move(this.combat, to)
    const fell = isKnockedOut(mover.character)
    // A character knocked out on the way first walks to where it falls.
    if (fell) await this.stage.walk(mover.character.id, result.path)
    for (const attack of result.opportunityAttacks) {
      this.say(`${attack.user.character.name} takes an attack of opportunity.`)
      await this.showAttack(attack)
    }
    if (!fell) await this.stage.walk(mover.character.id, result.path)
  }

  /**
   * Show an attack already resolved: both turn, the attack clip starts,
   * and when its blow lands the damage (or "MISS") pops over the target,
   * its hit points change and it reacts (hit or defeat clip). Ends when
   * both clips have.
   */
  private async showAttack(result: AbilityResult): Promise<void> {
    const user = result.user.character
    const target = result.target.character
    this.stage.face(user.id, result.target.position)
    this.stage.face(target.id, result.user.position)
    this.say(describeAttack(result))
    this.publish()
    const clips = this.clips[user.id]
    const gesture = (result.ability.range > 1 ? clips?.ranged : undefined) ?? clips
    const attack = gesture?.attack ?? ''
    const swing = this.stage.play(user.id, attack)
    await this.stage.wait(this.stage.clipDuration(user.id, attack) * (gesture?.impact ?? 1))
    if (!result.check?.success) {
      this.stage.popup(target.id, 'MISS', 'miss')
      await swing
      return
    }
    this.stage.popup(
      target.id,
      String(result.damage),
      result.check.critical ? 'critical' : 'damage',
    )
    this.shownHp.set(target.id, Math.max(0, (this.shownHp.get(target.id) ?? 0) - result.damage))
    this.publish()
    const reaction = this.clips[target.id]
    await Promise.all([
      swing,
      this.stage.play(target.id, (result.knockedOut ? reaction?.defeat : reaction?.hit) ?? ''),
    ])
  }

  /** Mark the cells the player's character can move to. */
  private showReach(): void {
    if (!this.playerTurn()) {
      this.stage.showCells([])
      return
    }
    this.stage.showCells(
      [...reachable(this.combat).values()].map((o) => ({
        stand: o.stand,
        color: o.provokes > 0 ? DANGER_COLOR : MOVE_COLOR,
      })),
    )
  }

  /** Mark by their corners the cells the hovered character could move to. */
  private showHoverReach(): void {
    const who = this.combat.order.find((c) => c.character.id === this.hovered)
    if (!who || combatOutcome(this.combat) !== 'ongoing') {
      this.stage.showReach([])
      return
    }
    const steps = who === currentCombatant(this.combat) ? who.movementLeft : MOVEMENT
    const color = who.character.faction === 'enemy' ? REACH_COLOR.other : REACH_COLOR.party
    this.stage.showReach(
      [...reachableBy(this.combat, who, steps).values()].map((o) => ({ stand: o.stand, color })),
    )
  }

  private say(line: string): void {
    this.log = [...this.log, line].slice(-LOG_LINES)
  }

  private publish(): void {
    this.onChange(this.view())
  }
}

/** Last line of the log, by outcome. */
const END_LINE: Readonly<Record<Exclude<CombatOutcome, 'ongoing'>, string>> = {
  victory: 'Victory!',
  defeat: 'Defeat.',
}

/** How a situation reads in the log and in the hint. */
const SITUATION_LABEL: Readonly<Record<Situation, string>> = {
  higher: 'higher ground',
  helped: 'helped',
  defending: 'target defending',
  screened: 'character on the line',
}

/**
 * How a check is rolled and why, as `advantage: higher ground`; empty
 * when nothing changes it. Situations that cancel read `cancelled: ...`.
 */
export function describeMode(mode: RollMode, situations: readonly Situation[]): string {
  if (situations.length === 0) return ''
  const why = situations.map((s) => SITUATION_LABEL[s]).join(', ')
  return `${mode === 'normal' ? 'cancelled' : mode}: ${why}`
}

/** One line telling an attack: the roll, the target number, what changed the roll and the result. */
export function describeAttack(result: AbilityResult): string {
  const user = result.user.character.name
  const target = result.target.character.name
  const check = result.check
  if (!check) return `${user} uses ${result.ability.name} on ${target}.`
  const bonus = check.total - check.natural
  const dice = check.rolls.length > 1 ? `[${check.rolls.join(', ')}] ` : ''
  const mode = describeMode(result.mode, result.situations)
  const roll = `${dice}${check.natural} ${bonus < 0 ? '-' : '+'} ${Math.abs(bonus)} = ${check.total} vs ${defense(result.target.character)}${mode ? `; ${mode}` : ''}`
  if (!check.success) return `${user} misses ${target} (${roll}).`
  const end = result.knockedOut ? `: ${target} is knocked out` : ''
  return `${user} ${check.critical ? 'crits' : 'hits'} ${target} (${roll}) for ${result.damage}${end}.`
}
