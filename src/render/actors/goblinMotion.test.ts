/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { describe, expect, it } from 'vitest'
import { Character } from './character'

/** Load the shipped meshopt model; omit materials so Node needs no image decoder. */
async function goblin(): Promise<Character> {
  const source = readFileSync(new URL('../../assets/models/goblin.glb', import.meta.url))
  const jsonLength = source.readUInt32LE(12)
  const document = JSON.parse(source.subarray(20, 20 + jsonLength).toString()) as {
    materials: unknown[]
    textures: unknown[]
    images: unknown[]
    meshes: { primitives: { material?: number }[] }[]
  }
  document.materials = []
  document.textures = []
  document.images = []
  for (const mesh of document.meshes)
    for (const primitive of mesh.primitives) delete primitive.material
  const json = new TextEncoder().encode(JSON.stringify(document))
  const padded = Math.ceil(json.length / 4) * 4
  const binary = source.subarray(20 + jsonLength)
  const bytes = new Uint8Array(20 + padded + binary.length)
  bytes.set(source.subarray(0, 20))
  const header = new DataView(bytes.buffer)
  header.setUint32(8, bytes.length, true)
  header.setUint32(12, padded, true)
  bytes.fill(32, 20, 20 + padded)
  bytes.set(json, 20)
  bytes.set(binary, 20 + padded)
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer, '')
  return new Character(gltf.scene, {
    clips: gltf.animations,
    names: { idle: 'goblin_combat_idle', walk: 'goblin_walk', run: 'goblin_run' },
    rules: {
      goblin_combat_idle: { weapon: 'sword', loop: true },
      goblin_walk: { weapon: 'sword', loop: true },
      goblin_run: { weapon: 'sword', loop: true },
    },
    sockets: new Map(),
  })
}

describe('shipped goblin animation', () => {
  it('holds the tierce blade upwards and towards the centre from the right hand', async () => {
    const character = await goblin()
    try {
      for (let f = 0; f < 240; f++) {
        character.update(1 / 60, () => ({ y: 0, normal: new Vector3(0, 1, 0) }))
        const grip = character.root.getObjectByName('Socket_Grip_R')
        if (!grip) throw new Error('Missing sword grip')
        const axis = new Vector3(0, 1, 0).applyQuaternion(grip.getWorldQuaternion(new Quaternion()))
        expect(axis.x).toBeGreaterThan(0.35)
        expect(axis.y).toBeGreaterThan(0.75)
        expect(axis.z).toBeGreaterThan(0.05)
      }
    } finally {
      character.dispose()
    }
  })

  it.each(['goblin_walk', 'goblin_run'])(
    'keeps %s knees continuous over an uneven support',
    async (clip) => {
      const character = await goblin()
      character.root.rotation.y = 1.3
      expect(character.play(clip)).toBe(true)
      const names = ['LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg']
      const previous = new Map<string, Quaternion>()
      try {
        for (let f = 0; f < 600; f++) {
          character.update(1 / 60, (_x, z) => ({
            y: z > 0.05 ? 0.3 : 0,
            normal: new Vector3(0, 1, 0),
          }))
          for (const name of names) {
            const bone = character.root.getObjectByName(`mixamorig${name}`)
            if (!bone) throw new Error(`Missing ${name}`)
            const current = bone.quaternion.clone().normalize()
            const before = previous.get(name)
            // Warm up the cross-fade, then check every phase of several strides.
            if (before && f > 120)
              expect(before.angleTo(current)).toBeLessThan((35 * Math.PI) / 180)
            previous.set(name, current)
          }
        }
      } finally {
        character.dispose()
      }
    },
  )
})
