/**
 * Normals of the scenery's outline hull.
 *
 * Layer: render (pure maths, no Three.js). The outline is the mesh drawn a
 * second time, pushed out along its normals (`actors/toonMaterial.ts`). On
 * hard edges a vertex position is shared by several vertices, one per
 * face, each with its face's normal: pushed along those, the faces come
 * apart and the hull opens. Here every vertex gets the average of the
 * normals found at its position, so the hull stays closed.
 */

/** Positions closer than this (world units) count as the same point. */
const WELD = 1 / 1024

/**
 * Outline normals of a mesh.
 *
 * @param positions Vertex positions (x, y, z), world units.
 * @param normals Vertex normals, unit length, same vertex order.
 * @returns One unit normal per vertex: the average of the normals of the
 *   vertices at the same position (its own when the average is null).
 */
export function outlineNormals(positions: Float32Array, normals: Float32Array): Float32Array {
  const count = positions.length / 3
  const sums = new Map<string, [number, number, number]>()
  const keys = new Array<string>(count)
  const at = (array: Float32Array, i: number): number => array[i] ?? 0
  for (let v = 0; v < count; v++) {
    const key =
      `${Math.round(at(positions, v * 3) / WELD)},` +
      `${Math.round(at(positions, v * 3 + 1) / WELD)},` +
      `${Math.round(at(positions, v * 3 + 2) / WELD)}`
    keys[v] = key
    const sum = sums.get(key)
    if (sum) {
      sum[0] += at(normals, v * 3)
      sum[1] += at(normals, v * 3 + 1)
      sum[2] += at(normals, v * 3 + 2)
    } else {
      sums.set(key, [at(normals, v * 3), at(normals, v * 3 + 1), at(normals, v * 3 + 2)])
    }
  }
  const out = new Float32Array(count * 3)
  for (let v = 0; v < count; v++) {
    const sum = sums.get(keys[v] ?? '') ?? [0, 0, 0]
    const length = Math.hypot(sum[0], sum[1], sum[2])
    // Opposite faces at one point (a thin sheet) cancel: keep the vertex's own normal.
    const own = length < 1e-6
    out[v * 3] = own ? at(normals, v * 3) : sum[0] / length
    out[v * 3 + 1] = own ? at(normals, v * 3 + 1) : sum[1] / length
    out[v * 3 + 2] = own ? at(normals, v * 3 + 2) : sum[2] / length
  }
  return out
}
