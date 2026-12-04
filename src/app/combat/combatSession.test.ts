import { describe, expect, it } from 'vitest'
import { createArenaMap } from '@/core/generators/arenaMap'
import { WalkArea, type Stand } from '@/core/navigation/walkArea'
import { startCombat, type Combat } from '@/core/rules/combat'
import type { Rng } from '@/core/rules/rng'
import {
  CombatSession,
  DANGER_COLOR,
  MOVE_COLOR,
  type CombatStage,
  type CombatView,
} from './combatSession'
import { createPocEncounter } from './encounter'

/** A generator whose `int` returns the given values in order, then 10 for ever. */
function scripted(...values: number[]): Rng {
  let i = 0
  return {
    next: () => 0,
    int: () => values[i++] ?? 10,
    pick: (items) => items[0] as never,
    state: () => 0,
  }
}

/** A stage that shows nothing and records what it was asked. */
function recorder(): CombatStage & { calls: string[]; cells: { stand: Stand; color: number }[] } {
  const stage = {
    calls: [] as string[],
    cells: [] as { stand: Stand; color: number }[],
    walk: (id: string, path: readonly Stand[]) => {
      const end = path[path.length - 1]
      stage.calls.push(`walk ${id} ${end?.x},${end?.z}`)
      return Promise.resolve()
    },
    play: (id: string, clip: string) => {
      stage.calls.push(`play ${id} ${clip}`)
      return Promise.resolve()
    },
    face: () => undefined,
    setActive: (id: string | null) => {
      stage.calls.push(`active ${id ?? 'none'}`)
    },
    showCells: (cells: readonly { stand: Stand; color: number }[]) => {
      stage.cells = [...cells]
    },
  }
  return stage
}

/** The prototype's encounter with scripted dice; `positions` overrides where the units start. */
function setup(rolls: number[], positions: Partial<Record<string, Stand>> = {}) {
  const units = createPocEncounter().map((u) => ({
    ...u,
    position: positions[u.character.id] ?? u.position,
  }))
  const combat: Combat = startCombat(new WalkArea(createArenaMap()), scripted(...rolls), units)
  const stage = recorder()
  const views: CombatView[] = []
  const session = new CombatSession(
    combat,
    stage,
    Object.fromEntries(units.map((u) => [u.character.id, u.clips])),
    (view) => views.push(view),
  )
  return { session, stage, views, combat }
}

const unit = (view: CombatView, id: string) => {
  const found = view.units.find((u) => u.id === id)
  if (!found) throw new Error(`no unit ${id}`)
  return found
}

describe('CombatSession', () => {
  it('starts on the player turn with the reachable cells marked', async () => {
    // Initiative: fighter 20 + 1, goblin 1 + 2.
    const { session, stage } = setup([20, 1])
    await session.start()
    const view = session.view()
    expect(view.playerTurn).toBe(true)
    expect(view.busy).toBe(false)
    expect(view.can).toEqual({
      move: true,
      attack: false,
      defend: true,
      disengage: false,
      endTurn: true,
    })
    expect(unit(view, 'fighter').active).toBe(true)
    expect(stage.cells.length).toBeGreaterThan(40)
    expect(stage.cells.every((c) => c.color === MOVE_COLOR)).toBe(true)
    expect(stage.calls).toContain('active fighter')
  })

  it('moves the fighter on a click and keeps its action', async () => {
    const { session, stage } = setup([20, 1])
    await session.start()
    await session.clickCell({ x: 8, y: 0, z: 8 })
    expect(stage.calls).toContain('walk fighter 8,8')
    expect(session.view().can.move).toBe(false)
    expect(session.view().can.defend).toBe(true)
    expect(stage.cells).toEqual([])
    // Out of reach: nothing happens.
    await session.clickCell({ x: 15, y: 0, z: 15 })
    expect(stage.calls.filter((c) => c.startsWith('walk'))).toHaveLength(1)
  })

  it('attacks the adjacent goblin, then the goblin answers', async () => {
    // Initiative 20, 1; fighter hits (15) for 1d8 = 5 (+3); goblin hits (18) for 1d6 = 4 (+1).
    const { session, stage } = setup([20, 1, 15, 5, 18, 4], {
      fighter: { x: 5, y: 0, z: 8 },
      goblin: { x: 6, y: 0, z: 8 },
    })
    await session.start()
    expect(session.view().can.attack).toBe(true)
    await session.clickUnit('goblin')
    let view = session.view()
    expect(unit(view, 'goblin').hp).toBe(14 - 8)
    expect(view.can.attack).toBe(false)
    expect(stage.calls).toContain('play fighter sword_slash')
    expect(stage.calls).toContain('play goblin sword_hit')

    await session.endTurn()
    view = session.view()
    expect(unit(view, 'fighter').hp).toBe(16 - 5)
    expect(view.playerTurn).toBe(true)
    expect(view.round).toBe(2)
    expect(stage.calls).toContain('play goblin sword_slash')
    expect(view.log.some((line) => line.startsWith('Goblin hits Fighter'))).toBe(true)
  })

  it('marks the cells that provoke an attack of opportunity', async () => {
    const { session, stage } = setup([20, 1], {
      fighter: { x: 5, y: 0, z: 8 },
      goblin: { x: 6, y: 0, z: 8 },
    })
    await session.start()
    const far = stage.cells.find((c) => c.stand.x === 2 && c.stand.z === 8)
    const near = stage.cells.find((c) => c.stand.x === 6 && c.stand.z === 9)
    expect(far?.color).toBe(DANGER_COLOR)
    expect(near?.color).toBe(MOVE_COLOR)
  })

  it('lets the goblin come and strike when it goes first', async () => {
    // Initiative: fighter 1 + 1, goblin 20 + 2. The goblin is 7 cells away: it only approaches.
    const { session, stage } = setup([1, 20])
    await session.start()
    expect(stage.calls.some((c) => c.startsWith('walk goblin'))).toBe(true)
    expect(session.view().playerTurn).toBe(true)
  })

  it('ends on a victory and ignores further inputs', async () => {
    // A critical hit: (1d8 = 8, + 3) x 2 = 22 on 14 hit points.
    const { session, stage } = setup([20, 1, 20, 8], {
      fighter: { x: 5, y: 0, z: 8 },
      goblin: { x: 6, y: 0, z: 8 },
    })
    await session.start()
    await session.attack()
    const view = session.view()
    expect(view.outcome).toBe('victory')
    expect(unit(view, 'goblin').knockedOut).toBe(true)
    expect(view.log[view.log.length - 1]).toBe('Victory!')
    expect(stage.calls).toContain('play goblin sword_defeat')
    expect(stage.calls[stage.calls.length - 1]).toBe('active none')
    const calls = stage.calls.length
    await session.defend()
    expect(stage.calls).toHaveLength(calls)
  })
})
