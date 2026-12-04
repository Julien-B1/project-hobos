<script setup lang="ts">
/**
 * Combat panel: the combat tracker (right: the characters in the order
 * they will play, the current one first, with hit points and the movement
 * left), the log and the actions of the player's turn (bottom centre), and
 * the result once the combat is over. Next to the actions, a hint tells
 * how the attack would reach the enemy under the cursor. Purely
 * presentational: shows a `CombatView` and emits the player's choices;
 * moving and targeting are done by clicking the map.
 */
import { computed } from 'vue'
import type { CombatView, UnitView } from '@/app/combat/combatSession'

/** An action button of the panel. */
export type CombatAction = 'attack' | 'defend' | 'disengage' | 'endTurn'

const props = defineProps<{
  /** Snapshot of the combat. */
  view: CombatView
}>()

/** The characters in the order they will play. */
const ordered = computed((): UnitView[] =>
  props.view.turnOrder.flatMap((id) => props.view.units.filter((unit) => unit.id === id)),
)

const emit = defineEmits<{
  /** The player picked an action. */
  action: [action: CombatAction]
  /** Start the combat again. */
  restart: []
}>()

const BUTTONS: readonly { action: CombatAction; label: string; title: string }[] = [
  { action: 'attack', label: 'Attack', title: 'Basic attack on the weakest enemy in reach' },
  { action: 'defend', label: 'Defend', title: 'Attacks against you have disadvantage' },
  { action: 'disengage', label: 'Disengage', title: 'Your moves provoke no attack of opportunity' },
  { action: 'endTurn', label: 'End turn', title: 'Pass to the next character' },
]
</script>

<template>
  <aside class="tracker" aria-label="Turn order">
    <header>Round {{ view.round }}</header>
    <TransitionGroup name="turn" tag="ol">
      <li
        v-for="unit in ordered"
        :key="unit.id"
        class="unit"
        :class="[unit.faction, { active: unit.active, down: unit.knockedOut }]"
      >
        <div class="who">
          <strong>{{ unit.name }}</strong>
          <span v-if="unit.knockedOut">KO</span>
          <span v-else-if="unit.defending">defending</span>
        </div>
        <div class="bar" role="img" :aria-label="`${unit.hp} of ${unit.maxHp} hit points`">
          <div class="fill" :style="{ width: `${(100 * unit.hp) / unit.maxHp}%` }" />
        </div>
        <div class="numbers">
          <span>{{ unit.hp }} / {{ unit.maxHp }} HP</span>
          <span
            v-if="unit.active"
            class="steps"
            :aria-label="`${unit.movementLeft} of ${unit.movement} cells of movement left`"
          >
            <i v-for="n in unit.movement" :key="n" :class="{ spent: n > unit.movementLeft }" />
          </span>
        </div>
      </li>
    </TransitionGroup>
  </aside>

  <section class="console" aria-label="Combat">
    <ol class="log" aria-live="polite">
      <li v-for="(line, i) in view.log" :key="i">{{ line }}</li>
    </ol>
    <div v-if="view.outcome !== 'ongoing'" class="result">
      <strong>{{ view.outcome === 'victory' ? 'Victory' : 'Defeat' }}</strong>
      <button type="button" @click="emit('restart')">Fight again</button>
    </div>
    <nav v-else class="actions" aria-label="Actions">
      <span class="turn">
        {{ view.hint ?? (view.playerTurn ? 'Your turn: click a cell to move' : 'Enemy turn') }}
      </span>
      <button
        v-for="button in BUTTONS"
        :key="button.action"
        type="button"
        :title="button.title"
        :disabled="!view.can[button.action]"
        @click="emit('action', button.action)"
      >
        {{ button.label }}
      </button>
    </nav>
  </section>
</template>

<style scoped>
.tracker,
.console {
  position: absolute;
  font:
    12px/1.3 ui-monospace,
    monospace;
}

/* Under the time of day picker (top right), above the map picker. */
.tracker {
  top: 56px;
  right: 12px;
  width: 170px;
}

.tracker header {
  margin-bottom: 6px;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgb(0 0 0 / 55%);
  text-align: center;
}

.tracker ol {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.unit {
  padding: 6px 8px;
  border: 1px solid rgb(255 255 255 / 15%);
  border-left: 4px solid #5fd37a;
  border-radius: 6px;
  background: rgb(0 0 0 / 55%);
  transition:
    transform 0.35s ease,
    margin 0.35s ease,
    opacity 0.35s ease;
}

.unit.enemy {
  border-left-color: #e2604f;
}

/* Whose turn it is: pulled out towards the map. */
.unit.active {
  margin-left: -14px;
  border-color: rgb(255 214 140 / 90%);
  background: rgb(40 30 10 / 75%);
}

.unit.down {
  opacity: 0.5;
}

/* Reordering of the list at each turn (TransitionGroup). */
.turn-move {
  transition: transform 0.35s ease;
}

.who,
.numbers {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.bar {
  height: 6px;
  margin: 4px 0;
  border-radius: 3px;
  background: rgb(255 255 255 / 15%);
  overflow: hidden;
}

.fill {
  height: 100%;
  background: #5fd37a;
  transition: width 0.25s ease;
}

.unit.enemy .fill {
  background: #e2604f;
}

/* Movement of the turn: one pip per cell, dimmed once walked. */
.steps {
  display: flex;
  gap: 2px;
}

.steps i {
  width: 6px;
  height: 6px;
  border-radius: 1px;
  background: #4aa8ff;
}

.steps i.spent {
  background: rgb(255 255 255 / 20%);
}

@media (prefers-reduced-motion: reduce) {
  .unit,
  .turn-move,
  .fill {
    transition: none;
  }
}

.console {
  left: 50%;
  transform: translateX(-50%);
  bottom: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: min(560px, 60vw);
  padding: 6px;
  border-radius: 6px;
  background: rgb(0 0 0 / 55%);
}

.log {
  margin: 0;
  padding: 0 4px;
  list-style: none;
  opacity: 0.85;
}

.log li:last-child {
  opacity: 1;
  font-weight: bold;
}

.actions,
.result {
  display: flex;
  align-items: center;
  gap: 4px;
}

.turn {
  flex: 1;
  padding: 0 4px;
  opacity: 0.8;
}

.result strong {
  flex: 1;
  padding: 0 4px;
  font-size: 14px;
}

button {
  padding: 4px 8px;
  border: 1px solid rgb(255 255 255 / 15%);
  border-radius: 4px;
  background: rgb(0 0 0 / 30%);
  color: inherit;
  font: inherit;
  cursor: pointer;
}

button:hover:enabled {
  background: rgb(255 255 255 / 12%);
}

button:disabled {
  opacity: 0.4;
  cursor: default;
}
</style>
