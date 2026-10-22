import type { PointCloudScene } from '@/entities/point-cloud'
import { describe, expect, it } from 'vitest'

import { computePointCloudBBoxCenter } from './compute-bbox-center'

describe('computePointCloudBBoxCenter', () => {
  it('возвращает центр ограничивающего прямоугольника', () => {
    const scene: PointCloudScene = {
      format: 'ply',
      positions: new Float32Array([-1, -1, -1, 1, 1, 5]),
      overviewPositions: new Float32Array(0),
    }
    expect(computePointCloudBBoxCenter(scene)).toEqual([0, 0, 2])
  })

  it('возвращает нули при отсутствии точек', () => {
    const scene: PointCloudScene = {
      format: 'pcd',
      positions: new Float32Array(0),
      overviewPositions: new Float32Array(0),
    }
    expect(computePointCloudBBoxCenter(scene)).toEqual([0, 0, 0])
  })
})
