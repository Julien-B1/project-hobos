import { describe, expect, it } from 'vitest'
import { MARK_INSET, buildCornersGeometry, buildMarksGeometry } from './cellMarks'

describe('buildMarksGeometry', () => {
  it('builds one inset quad per cell at the given heights', () => {
    const geometry = buildMarksGeometry([
      { x: 2, z: 3, heights: [0.5, 0.5, 1, 1], color: 0xffffff },
      { x: 4, z: 3, heights: [0, 0, 0, 0], color: 0xff0000 },
    ])
    const position = geometry.getAttribute('position')
    expect(position.count).toBe(8)
    expect(geometry.getIndex()?.count).toBe(12)
    expect(position.getX(0)).toBeCloseTo(2 + MARK_INSET)
    expect(position.getZ(3)).toBeCloseTo(4 - MARK_INSET)
    // Lifted a little above the surface, following its slope.
    expect(position.getY(0)).toBeGreaterThan(0.5)
    expect(position.getY(2) - position.getY(0)).toBeCloseTo(0.5)
    const color = geometry.getAttribute('color')
    expect([color.getX(4), color.getY(4), color.getZ(4)]).toEqual([1, 0, 0])
  })

  it('is empty without marks', () => {
    expect(buildMarksGeometry([]).getAttribute('position').count).toBe(0)
  })
})

describe('buildCornersGeometry', () => {
  it('builds two quads per corner, inside the mark, on the slope', () => {
    const geometry = buildCornersGeometry([{ x: 2, z: 3, heights: [0, 0, 1, 1], color: 0xffffff }])
    const position = geometry.getAttribute('position')
    expect(position.count).toBe(4 * 2 * 4)
    expect(geometry.getIndex()?.count).toBe(4 * 2 * 6)
    let lowest = Infinity
    let highest = -Infinity
    for (let i = 0; i < position.count; i++) {
      expect(position.getX(i)).toBeGreaterThanOrEqual(2 + MARK_INSET - 1e-6)
      expect(position.getX(i)).toBeLessThanOrEqual(3 - MARK_INSET + 1e-6)
      expect(position.getZ(i)).toBeGreaterThanOrEqual(3 + MARK_INSET - 1e-6)
      expect(position.getZ(i)).toBeLessThanOrEqual(4 - MARK_INSET + 1e-6)
      lowest = Math.min(lowest, position.getY(i))
      highest = Math.max(highest, position.getY(i))
    }
    // Follows the heights: from the low edge (z) to the high one.
    expect(highest - lowest).toBeCloseTo(1)
  })
})
