/**
 * Cell marks: coloured marks laid on a set of surface cells (the cells a
 * character can move to, in combat), in one of two styles: translucent
 * squares ({@link buildMarksGeometry}) or an "L" at each of the four
 * corners of the cell ({@link buildCornersGeometry}).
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

/** Corner style: length of each arm of an "L", in world units. */
export const CORNER_ARM = 0.24
/** Corner style: width of the arms of an "L", in world units. */
export const CORNER_WIDTH = 0.06

/** How the cells are marked. */
export type MarkStyle = 'fill' | 'corners'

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
   * @param style Squares (translucent) or corners (nearly opaque, drawn
   *   over the squares).
   */
  constructor(
    cutHeight: UniformNode<'float'>,
    private readonly style: MarkStyle = 'fill',
  ) {
    const material = new MeshBasicNodeMaterial({
      vertexColors: true,
      transparent: true,
      opacity: style === 'fill' ? 0.38 : 0.95,
      depthWrite: false,
      side: DoubleSide,
    })
    material.maskNode = positionWorld.y.lessThan(cutHeight)
    encodeOutput(material)
    this.mesh = new Mesh(new BufferGeometry(), material)
    this.mesh.name = `cell-marks ${style}`
    this.mesh.visible = false
    // After opaque geometry, with the other ground overlays.
    this.mesh.renderOrder = style === 'fill' ? 1 : 2
    this.mesh.raycast = () => undefined
  }

  /** Replace the marks; an empty list hides them. */
  show(marks: readonly CellMark[]): void {
    this.mesh.geometry.dispose()
    this.mesh.geometry =
      this.style === 'fill' ? buildMarksGeometry(marks) : buildCornersGeometry(marks)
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

/**
 * Geometry of the corner marks: an "L" at each corner of each cell, its
 * arms along the cell's edges ({@link CORNER_ARM} long, {@link CORNER_WIDTH}
 * wide), 2 quads per corner. Heights are interpolated between the four
 * corner heights of the mark.
 */
export function buildCornersGeometry(marks: readonly CellMark[]): BufferGeometry {
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const color = new Color()
  const span = 1 - 2 * MARK_INSET
  for (const mark of marks) {
    const [h00, h10, h01, h11] = mark.heights
    color.setHex(mark.color)
    /** A quad over [u0, u1] x [v0, v1], in fractions of the mark. */
    const quad = (u0: number, u1: number, v0: number, v1: number): void => {
      const base = positions.length / 3
      for (const [u, v] of [
        [u0, v0],
        [u1, v0],
        [u0, v1],
        [u1, v1],
      ] as const) {
        const height = (h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v
        positions.push(
          mark.x + MARK_INSET + u * span,
          height + LIFT,
          mark.z + MARK_INSET + v * span,
        )
        colors.push(color.r, color.g, color.b)
      }
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3)
    }
    const arm = CORNER_ARM / span
    const width = CORNER_WIDTH / span
    for (const fromU of [0, 1] as const) {
      for (const fromV of [0, 1] as const) {
        // From the corner towards the inside, along u then along v.
        const u = (d: number): number => (fromU === 0 ? d : 1 - d)
        const v = (d: number): number => (fromV === 0 ? d : 1 - d)
        const range = (a: number, b: number): [number, number] => [Math.min(a, b), Math.max(a, b)]
        quad(...range(u(0), u(arm)), ...range(v(0), v(width)))
        // The second arm starts after the first one's width: no overlap.
        quad(...range(u(0), u(width)), ...range(v(width), v(arm)))
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  geometry.setIndex(indices)
  return geometry
}
