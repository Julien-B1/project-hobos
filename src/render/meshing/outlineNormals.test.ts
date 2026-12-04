import { describe, expect, it } from 'vitest'
import { outlineNormals } from './outlineNormals'

describe('outlineNormals', () => {
  it('averages the normals of vertices sharing a position', () => {
    // Two vertices at the origin (faces +X and +Y), one alone at (1, 0, 0).
    const positions = new Float32Array([0, 0, 0, 0, 0, 0, 1, 0, 0])
    const normals = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1])
    const out = outlineNormals(positions, normals)
    const d = Math.SQRT1_2
    expect(Array.from(out.slice(0, 3))).toEqual([d, d, 0].map((n) => expect.closeTo(n, 6)))
    expect(Array.from(out.slice(3, 6))).toEqual([d, d, 0].map((n) => expect.closeTo(n, 6)))
    expect(Array.from(out.slice(6, 9))).toEqual([0, 0, 1])
  })

  it('keeps the own normal where opposite normals cancel', () => {
    const positions = new Float32Array([0, 0, 0, 0, 0, 0])
    const normals = new Float32Array([0, 1, 0, 0, -1, 0])
    expect(Array.from(outlineNormals(positions, normals))).toEqual([0, 1, 0, 0, -1, 0])
  })
})
