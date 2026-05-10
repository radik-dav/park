import type { PointCloudScene } from '@/entities/point-cloud'
import { describe, expect, it } from 'vitest'

import { computePointCloudBBoxCenter } from './compute-bbox-center'

describe('computePointCloudBBoxCenter', () => {
  it('возвращает центр ограничивающего прямоугольника', () => {
    const scene: PointCloudScene = {
      format: 'ply',
      points: [
        { x: -1, y: -1, z: -1 },
        { x: 1, y: 1, z: 5 },
      ],
    }
    expect(computePointCloudBBoxCenter(scene)).toEqual([0, 0, 2])
  })

  it('возвращает нули при отсутствии точек', () => {
    const scene: PointCloudScene = { format: 'pcd', points: [] }
    expect(computePointCloudBBoxCenter(scene)).toEqual([0, 0, 0])
  })
})
