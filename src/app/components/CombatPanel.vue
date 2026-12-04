<script setup lang="ts">
/**
 * Combat panel: who fights and their hit points (top centre), the log and
 * the actions of the player's turn (bottom centre), and the result once
 * the combat is over. Purely presentational: shows a `CombatView` and
 * emits the player's choices; moving and targeting are done by clicking
 * the map.
 */
import type { CombatView } from '@/app/combat/combatSession'

/** An action button of the panel. */
export type CombatAction = 'attack' | 'defend' | 'disengage' | 'endTurn'

defineProps<{
  /** Snapshot of the combat. */
  view: CombatView
}>()

const emit = defineEmits<{
  /** The player picked an action. */
  action: [action: CombatAction]
  /** Start the combat again. */
  restart: []
}>()

const BUTTONS: readonly { action: CombatAction; label: string; title: string }[] = [
  { action: 'attack', label: 'Attack', title: 'Basic attack on the adjacent enemy' },
  { action: 'defend', label: 'Defend', title: 'Attacks against you have disadvantage' },
  { action: 'disengage', label: 'Disengage', title: 'Your move provokes no attack of opportunity' },
  { action: 'endTurn', label: 'End turn', title: 'Pass to the next character' },
]
</script>

<template>
  <section class="units" aria-label="Combatants">
    <article
      v-for="unit in view.units"
      :key="unit.id"
      class="unit"
      :class="[unit.faction, { active: unit.active, down: unit.knockedOut }]"
    >
      <header>
        <strong>{{ unit.name }}</strong>
        <span v-if="unit.knockedOut">KO</span>
        <span v-else-if="unit.defending">defending</span>
      </header>
      <div class="bar" role="img" :aria-label="`${unit.hp} of ${unit.maxHp} hit points`">
        <div class="fill" :style="{ width: `${(100 * unit.hp) / unit.maxHp}%` }" />
      </div>
      <footer>{{ unit.hp }} / {{ unit.maxHp }} HP</footer>
    </article>
  </section>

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
        Round {{ view.round }} ·
        {{ view.playerTurn ? 'your turn: click a cell to move' : 'enemy turn' }}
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
.units,
.console {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  font:
    12px/1.3 ui-monospace,
    monospace;
}

.units {
  top: 12px;
  display: flex;
  gap: 8px;
}

.unit {
  width: 150px;
  padding: 6px 8px;
  border: 1px solid rgb(255 255 255 / 15%);
  border-radius: 6px;
  background: rgb(0 0 0 / 55%);
}

.unit.active {
  border-color: rgb(255 214 140 / 80%);
}

.unit.down {
  opacity: 0.55;
}

.unit header {
  display: flex;
  justify-content: space-between;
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
  transition: width 0.3s ease;
}

.unit.enemy .fill {
  background: #e2604f;
}

.console {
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
