import { describe, expect, it } from 'vitest'

import type { PointCloudScene } from '@/entities/point-cloud'

import { createDefaultCuboid } from './create-default-cuboid'

describe('createDefaultCuboid', () => {
  it('без сцены центр — мировой ноль', () => {
    const cuboid = createDefaultCuboid(null)

    expect(cuboid).toEqual({
      className: 'Объект',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [2, 1, 1.5],
    })
  })

  it('со сценой центр — по bbox сцены', () => {
    const scene: PointCloudScene = {
      format: 'ply',
      points: [
        { x: -2, y: 0, z: 4 },
        { x: 6, y: 8, z: 10 },
      ],
    }

    const cuboid = createDefaultCuboid(scene)

    expect(cuboid.position).toEqual([2, 4, 7])
  })
})
