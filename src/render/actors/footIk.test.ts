import { Bone, Group, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { FootIk } from './footIk'

describe('foot IK on authored flat ground', () => {
  it('keeps the authored knee plane when both ankles already meet their targets', () => {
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
})
