import { Bone, Group, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { FootIk } from './footIk'

/** Bent legs with a slightly outward knee plane and flat toes, in model units. */
function bentLegs(): { model: Group; knees: Bone[] } {
  const model = new Group()
  const knees: Bone[] = []
  for (const [side, x] of [
    ['Left', 0.1],
    ['Right', -0.1],
  ] as const) {
    const thigh = new Bone()
    thigh.name = `mixamorig${side}UpLeg`
    thigh.position.set(x, 0.8, 0)
    const shin = new Bone()
    shin.name = `mixamorig${side}Leg`
    shin.position.set(0.02, -0.35, 0.12)
    const foot = new Bone()
    foot.name = `mixamorig${side}Foot`
    foot.position.set(-0.02, -0.35, -0.12)
    const toe = new Bone()
    toe.name = `mixamorig${side}ToeBase`
    toe.position.set(0, -0.08, 0.08)
    thigh.add(shin)
    shin.add(foot)
    foot.add(toe)
    model.add(thigh)
    knees.push(shin)
  }
  return { model, knees }
}

describe('foot IK on authored ground', () => {
  it('does not over-tilt a foot when the gait lowers its ankle below the standing height', () => {
    const { model, knees } = bentLegs()
    const ik = new FootIk(model, model)
    ik.captureStance()
    for (const knee of knees) {
      if (!knee.parent) throw new Error('Missing thigh')
      knee.parent.position.y -= 0.05
    }
    const normal = new Vector3(0, 1, 0.3).normalize()
    ik.update(1 / 60, 0, (_x, z) => ({ y: -0.3 * z, normal }), true, false)
    for (const knee of knees) {
      const foot = knee.children[0]
      if (!foot) throw new Error('Missing foot')
      const up = new Vector3(0, 1, 0).applyQuaternion(foot.getWorldQuaternion(new Quaternion()))
      expect(up.distanceTo(normal)).toBeLessThan(1e-5)
    }
  })

  it('does not fold a lifted knee past 150 degrees to reach a higher support', () => {
    const { model, knees } = bentLegs()
    for (const knee of knees) {
      knee.position.set(0, -0.35, 0)
      const foot = knee.children[0]
      if (!foot) throw new Error('Missing foot')
      foot.position.set(0, -0.35, 0)
    }
    const ik = new FootIk(model, model)
    ik.captureStance()
    for (let f = 0; f < 120; f++) {
      for (const knee of knees) {
        const thigh = knee.parent
        const foot = knee.children[0]
        if (!thigh || !foot) throw new Error('Missing leg')
        thigh.rotation.set(-0.9, 0, 0)
        knee.rotation.set(1.8, 0, 0)
        foot.rotation.set(-0.9, 0, 0)
      }
      ik.update(1 / 60, 0, () => ({ y: 0.6, normal: new Vector3(0, 1, 0) }), true, false)
      for (const knee of knees) {
        const thigh = knee.parent
        const foot = knee.children[0]
        if (!thigh || !foot) throw new Error('Missing leg')
        const hip = thigh.getWorldPosition(new Vector3())
        const joint = knee.getWorldPosition(new Vector3())
        const ankle = foot.getWorldPosition(new Vector3())
        const upper = joint.clone().sub(hip)
        const lower = ankle.clone().sub(joint)
        expect(upper.angleTo(lower)).toBeLessThanOrEqual((150 * Math.PI) / 180 + 1e-6)
        expect(ankle.y).toBeLessThan(hip.y - 0.1)
      }
    }
  })

  it('limits ankle correction speed when a foot crosses a terrain edge', () => {
    const { model, knees } = bentLegs()
    const ik = new FootIk(model, model)
    ik.captureStance()
    let previous = knees.map((knee) => knee.children[0]?.getWorldPosition(new Vector3()))
    for (let f = 0; f < 120; f++) {
      model.traverse((node) => {
        if (node.type === 'Bone') node.quaternion.identity()
      })
      const height = f < 30 ? 0 : 0.3
      ik.update(1 / 60, 0, () => ({ y: height, normal: new Vector3(0, 1, 0) }), true, false)
      const current = knees.map((knee) => knee.children[0]?.getWorldPosition(new Vector3()))
      current.forEach((position, i) => {
        const before = previous[i]
        if (!position || !before) throw new Error('Missing foot position')
        // A 30 cm support change must take several frames. The angular
        // correction limit can slightly change the ankle's exact path.
        expect(Math.abs(position.y - before.y)).toBeLessThan(0.05)
        if (f > 60) expect(position.y).toBeCloseTo(0.4, 5)
      })
      previous = current
    }
  })

  it.each([0, 1.3])('keeps a nearly straight moving knee stable at yaw %s', (yaw) => {
    const { model, knees } = bentLegs()
    for (const knee of knees) {
      knee.position.set(0, -0.35, 0)
      const foot = knee.children[0]
      if (!foot) throw new Error('Missing foot')
      foot.position.set(0, -0.35, 0)
    }
    model.rotation.y = yaw
    const ik = new FootIk(model, model)
    ik.captureStance()
    let previous: Vector3[] | undefined
    for (let f = 0; f < 120; f++) {
      for (const knee of knees) {
        const thigh = knee.parent
        const foot = knee.children[0]
        if (!thigh || !foot) throw new Error('Missing leg')
        thigh.rotation.set(0.25, 0, 0)
        knee.rotation.set(0.00001, 0, 0)
        foot.rotation.set(-0.25001, 0, 0)
        // Tiny side noise must not select an entirely different bend plane
        // as an extended leg passes through this part of the stride.
        knee.position.x = f % 2 === 0 ? 0.0001 : -0.0001
      }
      ik.update(1 / 60, 0, () => ({ y: 0.04, normal: new Vector3(0, 1, 0) }), true, false)
      const current = knees.map((knee) => knee.getWorldPosition(new Vector3()))
      current.forEach((position, i) => {
        const before = previous?.[i]
        if (before && f > 30) expect(position.distanceTo(before)).toBeLessThan(0.001)
      })
      previous = current
    }
  })

  it('keeps the authored knee plane when both ankles already meet their targets', () => {
    const { model, knees } = bentLegs()
    const ik = new FootIk(model, model)
    ik.captureStance()
    const expected = knees.map((knee) => knee.getWorldPosition(new Vector3()))
    for (let f = 0; f < 180; f++) {
      ik.update(1 / 60, 0, () => ({ y: 0, normal: new Vector3(0, 1, 0) }), true, false)
      knees.forEach((knee, i) => {
        expect(
          knee.getWorldPosition(new Vector3()).distanceTo(expected[i] ?? new Vector3()),
        ).toBeLessThan(1e-8)
      })
    }
  })

  it('approaches the authored knee plane continuously for a tiny ground correction', () => {
    const { model, knees } = bentLegs()
    const ik = new FootIk(model, model)
    ik.captureStance()
    const expected = knees.map((knee) => knee.getWorldPosition(new Vector3()))
    ik.update(1 / 60, 0, () => ({ y: 0.0001, normal: new Vector3(0, 1, 0) }), true, false)
    knees.forEach((knee, i) => {
      expect(
        knee.getWorldPosition(new Vector3()).distanceTo(expected[i] ?? new Vector3()),
      ).toBeLessThan(0.0003)
    })
  })
})
