/**
 * Cell marks: translucent coloured squares laid on a set of surface cells
 * (the cells a character can move to, in combat).
 *
 * Layer: render. One mesh for all the marks, rebuilt when the set changes
 * (a few times per turn, never per frame): one quad per cell, its four
 * corner heights given by the caller, so it follows the drawn ground. One
 * draw call, no texture.
 */
import { positionWorld } from 'three/tsl'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  type UniformNode,
} from 'three/webgpu'
import { encodeOutput } from './outputEncoding'

/** Gap left between a mark and the edge of its cell, in world units. */
export const MARK_INSET = 0.06

/** Lift above the surface, in world units (no z-fighting with the ground). */
const LIFT = 0.035

/** One marked cell. */
export interface CellMark {
  /** Cell coordinates: the mark covers [x, x + 1] x [z, z + 1]. */
  readonly x: number
  readonly z: number
  /**
   * World heights of the surface at the four corners of the mark, in the
   * order (x, z), (x + 1, z), (x, z + 1), (x + 1, z + 1).
   */
  readonly heights: readonly [number, number, number, number]
  /** Colour (sRGB hex). */
  readonly color: number
}

/** The marks of a scene. Hidden until `show` is called with cells. */
export class CellMarks {
  /** Scene object to add to the scene once. */
  readonly mesh: Mesh

  /**
   * @param cutHeight Cut height uniform (world units): the marks are cut
   *   like the scene.
   */
  constructor(cutHeight: UniformNode<'float'>) {
    const material = new MeshBasicNodeMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: DoubleSide,
    })
    material.maskNode = positionWorld.y.lessThan(cutHeight)
    encodeOutput(material)
    this.mesh = new Mesh(new BufferGeometry(), material)
    this.mesh.name = 'cell-marks'
    this.mesh.visible = false
    // After opaque geometry, with the other ground overlays.
    this.mesh.renderOrder = 1
    this.mesh.raycast = () => undefined
  }

  /** Replace the marks; an empty list hides them. */
  show(marks: readonly CellMark[]): void {
    this.mesh.geometry.dispose()
    this.mesh.geometry = buildMarksGeometry(marks)
    this.mesh.visible = marks.length > 0
  }

  /** Release the geometry and the material. */
  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as MeshBasicNodeMaterial).dispose()
  }
}

/** Geometry of the marks: 4 vertices and 2 triangles per cell, coloured per vertex. */
export function buildMarksGeometry(marks: readonly CellMark[]): BufferGeometry {
  const positions = new Float32Array(marks.length * 12)
  const colors = new Float32Array(marks.length * 12)
  const indices: number[] = []
  const color = new Color()
  marks.forEach((mark, i) => {
    const [h00, h10, h01, h11] = mark.heights
    const x0 = mark.x + MARK_INSET
    const x1 = mark.x + 1 - MARK_INSET
    const z0 = mark.z + MARK_INSET
    const z1 = mark.z + 1 - MARK_INSET
    positions.set(
      [x0, h00 + LIFT, z0, x1, h10 + LIFT, z0, x0, h01 + LIFT, z1, x1, h11 + LIFT, z1],
      i * 12,
    )
    color.setHex(mark.color)
    for (let v = 0; v < 4; v++) colors.set([color.r, color.g, color.b], i * 12 + v * 3)
    const a = i * 4
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('color', new BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  return geometry
}
