<script setup lang="ts">
/**
 * Full-size canvas hosting the 3D engine.
 *
 * Creates the engine when mounted and disposes it when unmounted. The engine
 * instance is a plain (non-reactive) variable: Three.js objects must never be
 * wrapped in Vue proxies. Only the HUD snapshot is reactive. The time of
 * day and the cut height are props applied live.
 *
 * The map settings and grid visibility are read once, at mount: switching
 * the map remounts this component (App.vue changes its `key`), which
 * disposes the engine and input bindings and builds fresh ones on a new
 * canvas element. Regenerating in place would need an engine API to swap
 * the map; a remount reuses the existing create/dispose path instead.
 *
 * Start-up order, behind the loading screen (App.vue): let the screen
 * paint (map generation blocks the main thread), generate the map, create
 * the engine, frame the whole map as the farthest zoom, load the
 * character and centre the camera on it, draw a first frame, then emit
 * `ready`.
 *
 * The `arena` map is the combat prototype: instead of the free-roaming
 * character, the encounter's characters are loaded and a `CombatSession`
 * plays the combat on the engine; clicks go to the session (move, attack)
 * and its view is emitted as `combat`.
 */
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import type { TimeOfDay } from '@/render/timeOfDay'
import { Engine, type EngineHudState } from '@/render/engine'
import type { ClipRules } from '@/render/actors/animationLibrary'
import { config, readUrlFlags, type MapSettings } from '@/app/config'
import { bindInputs, type InputTarget } from '@/app/input/bindings'
import {
  CombatSession,
  type CombatStage,
  type CombatView,
  type PopupKind,
} from '@/app/combat/combatSession'
import { POC_ABILITIES, createPocEncounter } from '@/app/combat/encounter'
import type { CombatAction } from './CombatPanel.vue'
import { startCombat } from '@/core/rules/combat'
import { createRng } from '@/core/rules/rng'
import { createDebugEdits } from '@/app/editing/debugEdits'
import { createTestMap } from '@/core/generators/catalog'
import type { SessionInfo } from '@/app/session'
import fighterUrl from '@/assets/models/fighter.glb?url'
import wizardUrl from '@/assets/models/wizard.glb?url'
import goblinUrl from '@/assets/models/goblin.glb?url'
import humanoidUrl from '@/assets/animations/humanoid.glb?url'
import clipRules from '@/assets/animations/humanoid.clips.json'
import swordUrl from '@/assets/models/sword.glb?url'
import staffUrl from '@/assets/models/staff.glb?url'

/**
 * Character models and clip selection. The goblin carries its own armed
 * idle/walk/run; the wizard and fighter use the shared library with an arm
 * style (the wizard holds her arms clear of the skirt).
 */
const CHARACTERS = {
  goblin: {
    url: goblinUrl,
    weapon: { url: swordUrl, kind: 'sword' },
    clips: {
      idle: 'goblin_combat_idle',
      walk: 'goblin_walk',
      run: 'goblin_run',
    },
  },
  wizard: {
    url: wizardUrl,
    weapon: { url: staffUrl, kind: 'staff' },
    clips: {
      idle: 'look_around.001',
      walk: 'walk.001',
      run: 'run.001',
      arms: { abduction: 0.2, elbowFlex: 0.15, forwardFlex: 0.4, followThrough: 0.6, lag: 0.12 },
    },
  },
  fighter: {
    url: fighterUrl,
    weapon: { url: swordUrl, kind: 'sword' },
    clips: {
      idle: 'look_around.001',
      walk: 'walk.001',
      run: 'run.001',
      arms: { abduction: 0, elbowFlex: 0.1, forwardFlex: 0.3, followThrough: 0.5, lag: 0.1 },
    },
  },
} as const

/** Rules of the library clips, plus the goblin's own guard. */
const RULES = {
  ...clipRules,
  goblin_combat_idle: { weapon: 'sword', loop: true },
} satisfies ClipRules

/**
 * The same characters ready for combat: weapon in hand from the start, and
 * back to their own guard after a weapon clip.
 */
const COMBATANTS = {
  fighter: {
    ...CHARACTERS.fighter,
    clips: { ...CHARACTERS.fighter.clips, idle: 'sword_idle' },
    rules: RULES,
  },
  goblin: {
    ...CHARACTERS.goblin,
    rules: {
      ...RULES,
      sword_slash: { weapon: 'sword', then: 'goblin_combat_idle' },
      sword_hit: { weapon: 'sword', then: 'goblin_combat_idle' },
    } satisfies ClipRules,
  },
  wizard: {
    ...CHARACTERS.wizard,
    clips: { ...CHARACTERS.wizard.clips, idle: 'staff_idle' },
    rules: RULES,
  },
} as const

const props = defineProps<{
  /** Lighting of the scene; changes are applied live. */
  timeOfDay: TimeOfDay
  /** World height above which nothing is drawn (null: no cut); applied live. */
  cutHeight: number | null
  /** Map to generate; read at mount only (remount to switch, see above). */
  mapSettings: MapSettings
  /** Show the battle-map grid at start-up; read at mount only (G toggles it later). */
  grid: boolean
}>()

const emit = defineEmits<{
  /** Fired whenever the engine publishes a new HUD snapshot. */
  hud: [state: EngineHudState]
  /** Fired once at mount with the settings this map runs with. */
  session: [info: SessionInfo]
  /** Fired with each new state of the combat (arena map only). */
  combat: [view: CombatView]
  /** Fired once everything is loaded and drawn (or failed): hide the loading screen. */
  ready: []
}>()

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const error = ref<string | null>(null)

let engine: Engine | null = null
let unbindInputs: (() => void) | null = null
/** The combat being played (arena map only). */
let session: CombatSession | null = null

/** Height above a character's feet where its numbers pop, in world units. */
const POPUP_HEIGHT = 1.5

/** A number or word rising over a character, placed in CSS pixels on the canvas. */
interface Popup {
  readonly key: number
  readonly text: string
  readonly kind: PopupKind
  readonly x: number
  readonly y: number
}
const popups = ref<Popup[]>([])
let nextPopup = 0
let unmounted = false

/** Whether the component was unmounted (read through a call: it changes across awaits). */
function isUnmounted(): boolean {
  return unmounted
}

/** Resolves after the browser has painted at least one frame. */
function painted(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve()
      })
    })
  })
}

onMounted(async () => {
  // Generating the map blocks the main thread: show the loading screen first.
  await painted()
  if (!canvas.value || isUnmounted()) return
  const flags = readUrlFlags()
  const { map, seed, size, character } = props.mapSettings
  const world = createTestMap(map, {
    ...(seed === undefined ? {} : { seed }),
    ...(size === undefined ? {} : { size }),
  })
  emit('session', {
    map: world.id,
    seed: world.seed ?? null,
    width: world.width,
    depth: world.depth,
    mesher: flags.mesher,
    forceWebGL: flags.forceWebGL,
  })
  try {
    const created = await Engine.create(canvas.value, {
      forceWebGL: flags.forceWebGL,
      camera: config.camera,
      map: world.map,
      structures: world.structures,
      mesher: flags.mesher,
      shadows: flags.shadows,
      grid: props.grid,
      timeOfDay: props.timeOfDay,
      onHudChange: (state) => {
        // An engine disposed by a map switch must not overwrite the HUD of its successor.
        if (!unmounted) emit('hud', state)
      },
    })
    // The component may have been unmounted while the GPU was initialising.
    if (isUnmounted()) {
      created.dispose()
      return
    }
    engine = created
    engine.setCutHeight(props.cutHeight)
    const rig = engine.cameraRig
    // Keep the target over the map; the farthest zoom shows it whole.
    rig.setHome(world.home.x, world.home.y, world.home.z)
    rig.setTargetBounds({ minX: 0, maxX: world.width, minZ: 0, maxZ: world.depth })
    rig.setFitRadius(Math.hypot(world.width, world.depth) / 2)
    const engineRef = engine
    const edits = createDebugEdits(world.map, () => engineRef.hoveredHit)
    const inCombat = world.id === 'arena'
    const target = inCombat ? combatInputs(engineRef) : engineRef
    unbindInputs = bindInputs(canvas.value, target, config.input, edits)
    engine.start()
    if (inCombat) {
      await startEncounter(engineRef, seed ?? flags.seed)
      if (isUnmounted()) return
    } else {
      const feet = await engine
        .spawnCharacter(
          {
            ...CHARACTERS[character],
            libraryUrl: humanoidUrl,
            rules: RULES,
            ...(flags.pose ? { pose: flags.pose } : {}),
          },
          flags.spawn ?? world.home,
        )
        .catch((e: unknown) => {
          console.warn('Character failed to load:', e)
          return null
        })
      if (isUnmounted()) return
      // Start on the character (also the reset view, see Engine.resetView).
      if (feet) rig.setHome(feet.x, feet.y, feet.z)
    }
    // Optional start-up view (`?cam=`), e.g. for reproducible screenshots.
    const view = flags.camera
    if (view) {
      rig.setTarget(view.x, world.home.y, view.z)
      if (view.distance !== undefined) rig.zoomBy(view.distance / rig.currentDistance)
      if (view.yawDeg !== undefined) rig.rotateBy(((view.yawDeg - rig.yawDeg) * Math.PI) / 180)
    }
    await engine.rendered()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
  if (!isUnmounted()) emit('ready')
})

/**
 * Load the encounter's characters and start the combat on `engine`. The
 * session begins once a first frame is drawn (see `onMounted`).
 */
async function startEncounter(engine: Engine, seed: number): Promise<void> {
  const units = createPocEncounter()
  await Promise.all(
    units.map((unit) =>
      engine.spawnActor(
        unit.character.id,
        { ...COMBATANTS[unit.model], libraryUrl: humanoidUrl },
        unit.position,
      ),
    ),
  )
  const stage: CombatStage = {
    walk: (id, path) => engine.walkActor(id, path),
    play: (id, clip) => engine.playActorClip(id, clip),
    face: (id, towards) => {
      engine.faceActor(id, towards)
    },
    setActive: (id) => {
      engine.setActiveActor(id)
    },
    showCells: (cells) => {
      engine.showCells(cells)
    },
    showReach: (cells) => {
      engine.showCellCorners(cells)
    },
    clipDuration: (id, clip) => engine.actorClipDuration(id, clip),
    wait: (seconds) => engine.wait(seconds),
    popup: (id, text, kind) => {
      const at = engine.actorScreenPoint(id, POPUP_HEIGHT)
      if (at) popups.value.push({ key: nextPopup++, text, kind, x: at.x, y: at.y })
    },
  }
  const combat = startCombat(
    engine.walkable,
    createRng(seed),
    units.map(({ character, position }) => ({ character, position })),
  )
  session = new CombatSession(
    combat,
    stage,
    Object.fromEntries(units.map((unit) => [unit.character.id, unit.clips])),
    POC_ABILITIES,
    (view) => {
      if (!unmounted) emit('combat', view)
    },
  )
  void session.start()
}

/**
 * Inputs of the combat: the engine's, except that a left click goes to the
 * session (the character or the cell under the cursor) and a right click
 * does nothing.
 */
function combatInputs(engine: Engine): InputTarget {
  return {
    cameraRig: engine.cameraRig,
    setPointer: (x, y) => {
      engine.setPointer(x, y)
      session?.hoverUnit(engine.actorAtCursor())
    },
    clearPointer: () => {
      engine.clearPointer()
      session?.hoverUnit(null)
    },
    get gridVisible() {
      return engine.gridVisible
    },
    setGridVisible: (visible) => {
      engine.setGridVisible(visible)
    },
    toggleProbe: (id) => {
      engine.toggleProbe(id)
    },
    resetView: () => {
      engine.resetView()
    },
    select: () => {
      const id = engine.actorAtCursor()
      const cell = engine.hoveredHit?.surface
      if (id) void session?.clickUnit(id)
      else if (cell) void session?.clickCell(cell)
    },
    command: () => undefined,
  }
}

watch(
  () => props.timeOfDay,
  (time) => {
    engine?.setTimeOfDay(time)
  },
)

watch(
  () => props.cutHeight,
  (height) => {
    engine?.setCutHeight(height)
  },
)

defineExpose({
  /** Play a library clip on the character (action bar); false if not played. */
  playClip: (name: string): boolean => engine?.playClip(name) ?? false,
  /** The player picked an action of the combat panel. */
  combatAction: (action: CombatAction): void => {
    void session?.[action]()
  },
})

onBeforeUnmount(() => {
  unmounted = true
  unbindInputs?.()
  unbindInputs = null
  session = null
  engine?.dispose()
  engine = null
})
</script>

<template>
  <canvas ref="canvas" class="game-canvas" />
  <span
    v-for="popup in popups"
    :key="popup.key"
    class="popup"
    :class="popup.kind"
    :style="{ left: `${popup.x}px`, top: `${popup.y}px` }"
    @animationend="popups = popups.filter((p) => p !== popup)"
  >
    {{ popup.text }}
  </span>
  <p v-if="error" class="game-error">Renderer failed to start: {{ error }}</p>
</template>

<style scoped>
.game-canvas {
  display: block;
  width: 100%;
  height: 100%;
  /* The engine handles its own gestures (drag, wheel). */
  touch-action: none;
}

/* Damage or "MISS" over a character: rises and fades, then is removed. */
.popup {
  position: absolute;
  transform: translate(-50%, -50%);
  pointer-events: none;
  font:
    900 30px/1 system-ui,
    sans-serif;
  color: #ff3b30;
  /* Black copy offset to the bottom right. */
  text-shadow: 3px 3px 0 #000;
  animation: popup-rise 0.9s ease-out forwards;
}

.popup.critical {
  font-size: 42px;
  color: #ff6a00;
}

.popup.miss {
  font-size: 24px;
  color: #f2f2f2;
}

@keyframes popup-rise {
  from {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1.5);
  }

  15% {
    transform: translate(-50%, -70%) scale(1);
  }

  60% {
    opacity: 1;
  }

  to {
    opacity: 0;
    transform: translate(-50%, -260%) scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .popup {
    animation-duration: 1.4s;
    animation-timing-function: step-end;
  }
}

.game-error {
  position: absolute;
  inset: auto 0 0 0;
  margin: 0;
  padding: 12px 16px;
  background: #5a1e1e;
  color: #fff;
}
</style>
