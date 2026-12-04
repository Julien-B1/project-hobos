/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { AnimationClip, Quaternion, QuaternionKeyframeTrack } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { describe, expect, it } from 'vitest'
import type { ClipRules } from './animationLibrary'

/** The shipped animation library's clips (skeleton only: no mesh, no image). */
async function libraryClips(): Promise<AnimationClip[]> {
  const source = readFileSync(new URL('../../assets/animations/humanoid.glb', import.meta.url))
  const bytes = source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength)
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes, '')
  return gltf.animations
}

/** Kimodo clip descriptions (`tooling/kimodo/clips.json`). */
const kimodo = JSON.parse(
  readFileSync(new URL('../../../tooling/kimodo/clips.json', import.meta.url), 'utf8'),
) as { clips: Record<string, { loop?: boolean }> }

const rules = JSON.parse(
  readFileSync(new URL('../../assets/animations/humanoid.clips.json', import.meta.url), 'utf8'),
) as ClipRules

const A = new Quaternion()
const B = new Quaternion()

describe('shipped animation library', () => {
  it('holds every Kimodo clip', async () => {
    const names = new Set((await libraryClips()).map((c) => c.name))
    for (const name of Object.keys(kimodo.clips)) expect(names, name).toContain(name)
  })

  it('chains clips only to clips it holds', async () => {
    const names = new Set((await libraryClips()).map((c) => c.name))
    for (const [name, rule] of Object.entries(rules)) {
      if (rule.then) expect(names, `${name} then`).toContain(rule.then)
    }
  })

  it('ends every Kimodo cycle on its first pose', async () => {
    const clips = await libraryClips()
    for (const [name, spec] of Object.entries(kimodo.clips)) {
      if (!spec.loop) continue
      const clip = clips.find((c) => c.name === name)
      if (!clip) throw new Error(`Missing clip ${name}`)
      for (const track of clip.tracks) {
        if (!(track instanceof QuaternionKeyframeTrack)) continue
        const v = track.values
        const last = v.length - 4
        // Quantised by gltfpack: not exactly unit length.
        A.fromArray(v, 0).normalize()
        B.fromArray(v, last).normalize()
        // Within a tenth of a degree.
        expect(Math.abs(A.dot(B)), `${name} ${track.name}`).toBeGreaterThan(Math.cos(0.002))
      }
    }
  })
})
