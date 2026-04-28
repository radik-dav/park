import type { PointCloudScene } from '@/entities/point-cloud'
import { describe, expect, it } from 'vitest'

import { usePointCloudViewerStore } from './use-point-cloud-viewer-store'

describe('usePointCloudViewerStore', () => {
  it('сохраняет сцену после setScene', () => {
    const scene: PointCloudScene = {
      format: 'pcd',
      points: [{ x: 1, y: 2, z: 3 }],
    }

    usePointCloudViewerStore.getState().setScene(scene)

    expect(usePointCloudViewerStore.getState().scene).toEqual(scene)
  })
})
