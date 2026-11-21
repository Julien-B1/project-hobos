import { describe, expect, it } from 'vitest'
import {
  AnimationClip,
  Bone,
  Group,
  Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from 'three'
import { Character, RUN_SPEED, WALK_SPEED, gaitFor } from './character'

describe('procedural pose isolation', () => {
  it('restores constant animation tracks before applying another procedural correction', () => {
    const model = new Group()
    const bone = new Bone()
    bone.name = 'testBone'
    model.add(bone)
    const clip = new AnimationClip('constant', 4, [
      new QuaternionKeyframeTrack('testBone.quaternion', [0], [0, 0, 0, 1]),
    ])
    const character = new Character(model, {
      clips: [clip, new AnimationClip('walk', 1, [])],
      names: { idle: clip.name, walk: 'walk' },
      rules: {},
      sockets: new Map(),
    })
    const identity = new Quaternion()
    try {
      for (let f = 0; f < 240; f++) {
        character.update(1 / 60, () => null)
        expect(bone.quaternion.angleTo(identity)).toBeLessThan(1e-8)
        bone.rotateX(0.1)
      }
    } finally {
      character.dispose()
    }
  })

  it.each([0, 1.3])('does not accumulate foot corrections on a static slope at yaw %s', (yaw) => {
    const model = new Group()
    const bones: Bone[] = []
    for (const [side, x] of [
      ['Left', 0.1],
      ['Right', -0.1],
    ] as const) {
      const thigh = new Bone(),
        shin = new Bone(),
        foot = new Bone(),
        toe = new Bone()
      thigh.name = `mixamorig${side}UpLeg`
      thigh.position.set(x, 0.8, 0)
      shin.name = `mixamorig${side}Leg`
      shin.position.set(0.02, -0.35, 0.12)
      foot.name = `mixamorig${side}Foot`
      foot.position.set(-0.02, -0.35, -0.12)
      toe.name = `mixamorig${side}ToeBase`
      toe.position.set(0, -0.08, 0.08)
      model.add(thigh)
      thigh.add(shin)
      shin.add(foot)
      foot.add(toe)
      bones.push(thigh, shin, foot, toe)
    }
    const clip = new AnimationClip(
      'guard',
      4,
      bones.map((b) => new QuaternionKeyframeTrack(`${b.name}.quaternion`, [0], [0, 0, 0, 1])),
    )
    const character = new Character(model, {
      clips: [clip, new AnimationClip('walk', 1, [])],
      names: { idle: 'guard', walk: 'walk' },
      rules: { guard: { weapon: 'sword', loop: true } },
      sockets: new Map(),
    })
    character.root.rotation.y = yaw
    const normal = new Vector3(0, 1, -0.3).normalize()
    const ground = (_x: number, z: number) => ({ y: z * 0.3, normal })
    try {
      for (let f = 0; f < 240; f++) character.update(1 / 60, ground)
      const settled = bones.map((b) => b.quaternion.clone())
      for (let f = 0; f < 480; f++) {
        character.update(1 / 60, ground)
        bones.forEach((b, i) => {
          const expected = settled[i]
          if (!expected) throw new Error('Missing settled bone')
          expect(b.quaternion.angleTo(expected)).toBeLessThan(1e-5)
        })
      }
    } finally {
      character.dispose()
    }
  })
})

describe('armed default idle', () => {
  it('starts with the sword in hand and keeps it there when returning to idle', () => {
    const model = new Group()
    const hand = new Object3D()
    hand.name = 'Socket_Grip_R'
    hand.position.x = 1
    const sheath = new Object3D()
    sheath.name = 'Socket_Sheath_Sword'
    sheath.position.x = -1
    model.add(hand, sheath)
    const character = new Character(model, {
      clips: [new AnimationClip('guard', 4, []), new AnimationClip('walk', 1, [])],
      names: { idle: 'guard', walk: 'walk' },
      rules: { guard: { weapon: 'sword', loop: true } },
      sockets: new Map([
        [hand.name, hand],
        [sheath.name, sheath],
      ]),
      weapon: { model: new Group(), kind: 'sword' },
    })
    try {
      character.update(0, () => null)
      const sword = character.decals.find((o) => o.name === 'weapon-sword')
      expect(sword?.matrix.elements[12]).toBeGreaterThan(0)
      expect(character.play('guard')).toBe(true)
      character.update(0.5, () => null)
      expect(sword?.matrix.elements[12]).toBeGreaterThan(0)
    } finally {
      character.dispose()
    }
  })
})

describe('gaitFor', () => {
  it('walks 1 or 2 cells and runs farther', () => {
    expect(gaitFor(0)).toBe('idle')
    expect(gaitFor(1)).toBe('walk')
    expect(gaitFor(2)).toBe('walk')
    expect(gaitFor(3)).toBe('run')
  })

  it('runs twice as fast as it walks', () => {
    expect(RUN_SPEED / WALK_SPEED).toBeCloseTo(2)
  })
})
