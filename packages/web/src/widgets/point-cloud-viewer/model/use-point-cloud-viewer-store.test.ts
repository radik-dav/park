import type { PointCloudScene } from '@/entities/point-cloud'
import { beforeEach, describe, expect, it } from 'vitest'

import { usePointCloudViewerStore } from './use-point-cloud-viewer-store'

describe('usePointCloudViewerStore', () => {
  beforeEach(() => {
    usePointCloudViewerStore.getState().clearScene()
  })

  it('сохраняет сцену, fileName и sceneId после setScene', () => {
    const scene: PointCloudScene = {
      format: 'pcd',
      points: [{ x: 1, y: 2, z: 3 }],
    }

    usePointCloudViewerStore.getState().setScene(scene, 'test.pcd')

    const state = usePointCloudViewerStore.getState()
    expect(state.scene).toEqual(scene)
    expect(state.fileName).toBe('test.pcd')
    expect(state.sceneId).toEqual(expect.any(String))
  })

  it('очищает все поля после clearScene', () => {
    const scene: PointCloudScene = {
      format: 'ply',
      points: [{ x: 1, y: 2, z: 3 }],
    }

    usePointCloudViewerStore.getState().setScene(scene, 'cloud.ply')
    usePointCloudViewerStore.getState().clearScene()

    const state = usePointCloudViewerStore.getState()
    expect(state.scene).toBeNull()
    expect(state.fileName).toBeNull()
    expect(state.sceneId).toBeNull()
  })
})
