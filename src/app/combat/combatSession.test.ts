import { describe, expect, it } from 'vitest'
import { Material } from '@/core/materials'
import { WalkArea, type Stand } from '@/core/navigation/walkArea'
import { startCombat, type Combat } from '@/core/rules/combat'
import type { Rng } from '@/core/rules/rng'
import { packVoxel } from '@/core/voxel'
import { VoxelMap } from '@/core/voxelMap'
import {
  CombatSession,
  DANGER_COLOR,
  MOVE_COLOR,
  REACH_COLOR,
  type CombatStage,
  type CombatView,
} from './combatSession'
import { POC_ABILITIES, createPocEncounter } from './encounter'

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
function recorder(): CombatStage & {
  calls: string[]
  cells: { stand: Stand; color: number }[]
  reach: { stand: Stand; color: number }[]
} {
  const stage = {
    calls: [] as string[],
    cells: [] as { stand: Stand; color: number }[],
    reach: [] as { stand: Stand; color: number }[],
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
    showReach: (cells: readonly { stand: Stand; color: number }[]) => {
      stage.reach = [...cells]
    },
    clipDuration: () => 1,
    wait: (seconds: number) => {
      stage.calls.push(`wait ${seconds}`)
      return Promise.resolve()
    },
    popup: (id: string, text: string, kind: string) => {
      stage.calls.push(`popup ${id} ${text} ${kind}`)
    },
  }
  return stage
}

/** A 16 x 16 floor at level 0; `walls` are columns raised to the given top level. */
function ground(walls: readonly { x: number; z: number; top: number }[] = []): WalkArea {
  const map = new VoxelMap()
  const grass = packVoxel(Material.GRASS)
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) map.set(x, 0, z, grass)
  for (const w of walls) for (let y = 1; y <= w.top; y++) map.set(w.x, y, w.z, grass)
  return new WalkArea(map)
}

/** Where the characters stand when a test does not say. */
const START: Readonly<Record<string, Stand>> = {
  fighter: { x: 4, y: 0, z: 8 },
  wizard: { x: 4, y: 0, z: 8 },
  goblin: { x: 11, y: 0, z: 8 },
}

/**
 * Characters of the prototype's encounter (`goblin` is its first goblin)
 * on flat ground, with scripted dice. `positions` overrides where they
 * start; `ids` picks who fights.
 */
function setup(
  rolls: number[],
  positions: Partial<Record<string, Stand>> = {},
  ids: readonly string[] = ['fighter', 'goblin'],
  area: WalkArea = ground(),
) {
  const cast = createPocEncounter().map((u) =>
    u.character.id === 'goblin-a'
      ? { ...u, character: { ...u.character, id: 'goblin', name: 'Goblin' } }
      : u,
  )
  const units = ids.flatMap((id) =>
    cast
      .filter((u) => u.character.id === id)
      .map((u) => ({ ...u, position: positions[id] ?? START[id] ?? u.position })),
  )
  const combat: Combat = startCombat(area, scripted(...rolls), units)
  const stage = recorder()
  const views: CombatView[] = []
  const session = new CombatSession(
    combat,
    stage,
    Object.fromEntries(units.map((u) => [u.character.id, u.clips])),
    POC_ABILITIES,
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
    // 4 of the 5 cells walked: one more cell, in a second move.
    expect(unit(session.view(), 'fighter').movementLeft).toBe(1)
    expect(session.view().can.move).toBe(true)
    expect(session.view().can.defend).toBe(true)
    expect(stage.cells).toHaveLength(8)
    // Out of reach: nothing happens.
    await session.clickCell({ x: 15, y: 0, z: 15 })
    expect(stage.calls.filter((c) => c.startsWith('walk'))).toHaveLength(1)
    await session.clickCell({ x: 9, y: 0, z: 8 })
    expect(stage.calls).toContain('walk fighter 9,8')
    expect(session.view().can.move).toBe(false)
    expect(stage.cells).toEqual([])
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

  it('shows the damage and the reaction when the blow lands', async () => {
    const { session, stage, views } = setup([20, 1, 15, 5], {
      fighter: { x: 5, y: 0, z: 8 },
      goblin: { x: 6, y: 0, z: 8 },
    })
    await session.start()
    const before = views.length
    await session.clickUnit('goblin')
    const swing = stage.calls.indexOf('play fighter sword_slash')
    const landed = stage.calls.indexOf('wait 0.37')
    const popup = stage.calls.indexOf('popup goblin 8 damage')
    const reaction = stage.calls.indexOf('play goblin sword_hit')
    expect(swing).toBeGreaterThanOrEqual(0)
    expect(landed).toBeGreaterThan(swing)
    expect(popup).toBeGreaterThan(landed)
    expect(reaction).toBeGreaterThan(popup)
    // The hit point bar waits for the blow: the first view of the attack still shows 14.
    const during = views[before + 1]
    expect(during && unit(during, 'goblin').hp).toBe(14)
    expect(unit(session.view(), 'goblin').hp).toBe(6)
  })

  it('pops MISS on a failed attack', async () => {
    const { session, stage } = setup([20, 1, 2], {
      fighter: { x: 5, y: 0, z: 8 },
      goblin: { x: 6, y: 0, z: 8 },
    })
    await session.start()
    await session.clickUnit('goblin')
    expect(stage.calls).toContain('popup goblin MISS miss')
    expect(stage.calls).not.toContain('play goblin sword_hit')
  })

  it('marks by corners where a hovered character could go', async () => {
    const { session, stage } = setup([20, 1])
    await session.start()
    session.hoverUnit('goblin')
    // 5 cells around (11, 8) on the 16 x 16 arena: x 6 to 15, z 3 to 13, minus its own cell.
    expect(stage.reach).toHaveLength(10 * 11 - 1)
    expect(stage.reach.every((c) => c.color === REACH_COLOR.other)).toBe(true)
    session.hoverUnit('fighter')
    expect(stage.reach.every((c) => c.color === REACH_COLOR.party)).toBe(true)
    session.hoverUnit(null)
    expect(stage.reach).toEqual([])
  })

  it('lists the characters in the order they will play', async () => {
    const { session } = setup([20, 1])
    await session.start()
    expect(session.view().turnOrder).toEqual(['fighter', 'goblin'])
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

  it('shoots from a distance and tells how the shot would go', async () => {
    // Initiative: wizard 20 + 1, goblin 1 + 2. Bolt: 15 + 3 + 1 vs 12, 1d6 = 4 (+3).
    const { session, stage } = setup([20, 1, 15, 4], { goblin: { x: 9, y: 0, z: 8 } }, [
      'wizard',
      'goblin',
    ])
    await session.start()
    expect(session.view().hint).toBeNull()
    session.hoverUnit('goblin')
    expect(session.view().hint).toBe('Arcane bolt on Goblin: normal roll')
    expect(session.view().can.attack).toBe(true)
    await session.clickUnit('goblin')
    expect(stage.calls).toContain('play wizard staff_cast')
    expect(stage.calls).toContain('popup goblin 7 damage')
    expect(session.view().hint).toBeNull()
  })

  it('cannot shoot through a wall or out of range, and strikes an adjacent enemy', async () => {
    const wall = ground([{ x: 7, z: 8, top: 4 }])
    const hidden = setup([20, 1], { goblin: { x: 9, y: 0, z: 8 } }, ['wizard', 'goblin'], wall)
    await hidden.session.start()
    hidden.session.hoverUnit('goblin')
    expect(hidden.session.view().hint).toBe('Arcane bolt: no line of sight to Goblin')
    expect(hidden.session.view().can.attack).toBe(false)
    await hidden.session.clickUnit('goblin')
    expect(hidden.stage.calls.some((c) => c.startsWith('play wizard'))).toBe(false)

    const far = setup([20, 1], {}, ['wizard', 'goblin'])
    await far.session.start()
    far.session.hoverUnit('goblin')
    expect(far.session.view().hint).toBe('Arcane bolt: Goblin is out of range (7 cells, reach 6)')

    const close = setup([20, 1], { goblin: { x: 5, y: 0, z: 8 } }, ['wizard', 'goblin'])
    await close.session.start()
    close.session.hoverUnit('goblin')
    expect(close.session.view().hint).toBe('Staff on Goblin: normal roll')
    await close.session.clickUnit('goblin')
    expect(close.stage.calls).toContain('play wizard staff_strike')
  })

  it('tells what changes the roll, in the hint and in the log', async () => {
    // The wizard on a column 1 cell high; the fighter between it and the goblin.
    const hill = ground([{ x: 4, z: 8, top: 2 }])
    // Initiative wizard 20, fighter 10, goblin 1; bolt 12 + 4 hits.
    const { session } = setup(
      [20, 10, 1, 12, 4],
      { wizard: { x: 4, y: 2, z: 8 }, fighter: { x: 6, y: 0, z: 8 }, goblin: { x: 8, y: 0, z: 8 } },
      ['wizard', 'fighter', 'goblin'],
      hill,
    )
    await session.start()
    session.hoverUnit('goblin')
    expect(session.view().hint).toBe(
      'Arcane bolt on Goblin: cancelled: higher ground, character on the line',
    )
    await session.clickUnit('goblin')
    const line = session.view().log.find((l) => l.startsWith('Wizard hits Goblin'))
    expect(line).toContain('vs 12; cancelled: higher ground, character on the line)')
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
