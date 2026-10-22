import { describe, expect, it } from 'vitest'

import type { PointCloudScene } from '@/entities/point-cloud'

import { createDefaultCuboid } from './create-default-cuboid'

describe('createDefaultCuboid', () => {
  it('без сцены центр — мировой ноль', () => {
    const cuboid = createDefaultCuboid(null)

    expect(cuboid).toEqual({
      classId: 'car',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [2, 1, 1.5],
    })
  })

  it('со сценой центр — по bbox сцены', () => {
    const scene: PointCloudScene = {
      format: 'ply',
      positions: new Float32Array([-2, 0, 4, 6, 8, 10]),
      overviewPositions: new Float32Array(0),
    }

    const cuboid = createDefaultCuboid(scene)

    expect(cuboid.position).toEqual([2, 4, 7])
  })
})
