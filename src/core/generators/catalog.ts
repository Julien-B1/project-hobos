/**
 * Catalog of test maps selectable at start-up.
 *
 * Layer: core (pure TypeScript). Gives each generated map the metadata the
 * app needs to frame it: footprint and a home point for the camera.
 */
import { VOXEL_HEIGHT } from '../coords'
import type { VoxelMap } from '../voxelMap'
import { ARENA_SIZE, createArenaMap } from './arenaMap'
import { createFlatMap } from './flatMap'
import { StructureSet } from '../structures/structureSet'
import { BRIDGES_LAYOUT, createBridgesWorld } from './bridgesShowcaseMap'
import { KITCHEN_SINK_LAYOUT, createKitchenSinkWorld } from './kitchenSinkMap'
import { createRiverMap } from './riverMap'

/** Identifiers of the available test maps. */
export const TEST_MAP_IDS = ['flat', 'river', 'kitchen-sink', 'bridges', 'arena'] as const

/** One of {@link TEST_MAP_IDS}. */
export type TestMapId = (typeof TEST_MAP_IDS)[number]

/** A generated map with framing metadata. */
export interface TestMap {
  readonly id: TestMapId
  readonly map: VoxelMap
  /** Footprint along X, in cells (map covers x in [0, width)). */
  readonly width: number
  /** Footprint along Z, in cells (map covers z in [0, depth)). */
  readonly depth: number
  /** Camera home target, in world units. */
  readonly home: { readonly x: number; readonly y: number; readonly z: number }
  /** Seed actually used (procedural maps only, defaults resolved). */
  readonly seed?: number
  /** Structures placed on the map (bridges...), already stamped into `map`. */
  readonly structures: StructureSet
}

/** Type guard for map ids coming from untrusted input (URL). */
export function isTestMapId(value: string): value is TestMapId {
  return (TEST_MAP_IDS as readonly string[]).includes(value)
}

/** Options for {@link createTestMap}. */
export interface TestMapOptions {
  /** Seed for procedural maps (ignored by fixed maps). */
  readonly seed?: number
  /** Edge length in cells for procedural maps (ignored by fixed maps). */
  readonly size?: number
}

/** Generate a test map by id. */
export function createTestMap(id: TestMapId, options: TestMapOptions = {}): TestMap {
  switch (id) {
    case 'river': {
      const river = createRiverMap({
        ...(options.seed === undefined ? {} : { seed: options.seed }),
        ...(options.size === undefined ? {} : { size: options.size }),
      })
      const c = river.size / 2
      return {
        id,
        map: river.map,
        structures: river.structures,
        width: river.size,
        depth: river.size,
        home: { x: c, y: river.heightAt(c, c) * VOXEL_HEIGHT, z: c },
        seed: river.seed,
      }
    }
    case 'flat':
      return {
        id,
        map: createFlatMap(32, 32),
        structures: new StructureSet(),
        width: 32,
        depth: 32,
        home: { x: 16, y: VOXEL_HEIGHT, z: 16 },
      }
    case 'arena':
      return {
        id,
        map: createArenaMap(),
        structures: new StructureSet(),
        width: ARENA_SIZE,
        depth: ARENA_SIZE,
        home: { x: ARENA_SIZE / 2, y: VOXEL_HEIGHT, z: ARENA_SIZE / 2 },
      }
    case 'kitchen-sink': {
      const { width, depth } = KITCHEN_SINK_LAYOUT.size
      const world = createKitchenSinkWorld()
      return {
        id,
        map: world.map,
        structures: world.structures,
        width,
        depth,
        home: { x: width / 2, y: KITCHEN_SINK_LAYOUT.groundTop * VOXEL_HEIGHT, z: depth / 2 },
      }
    }
    case 'bridges': {
      const { width, depth } = BRIDGES_LAYOUT.size
      const world = createBridgesWorld()
      return {
        id,
        map: world.map,
        structures: world.structures,
        width,
        depth,
        home: { x: width / 2, y: BRIDGES_LAYOUT.groundTop * VOXEL_HEIGHT, z: depth / 2 },
      }
    }
  }
}
