import type { PointCloudSceneData } from '@/entities/scene'
import { beforeEach, describe, expect, it } from 'vitest'

import { usePointCloudViewerStore } from './use-point-cloud-viewer-store'

describe('usePointCloudViewerStore', () => {
  beforeEach(() => {
    usePointCloudViewerStore.getState().clearScene()
  })

  it('сохраняет сцену, fileName и sceneId после setScene', () => {
    const scene: PointCloudSceneData = {
      kind: 'point_cloud',
      format: 'pcd',
      positions: new Float32Array([1, 2, 3]),
      overviewPositions: new Float32Array(0),
    }

    usePointCloudViewerStore.getState().setScene(scene, 'test.pcd')

    const state = usePointCloudViewerStore.getState()
    expect(state.scene).toEqual(scene)
    expect(state.fileName).toBe('test.pcd')
    expect(state.sceneId).toEqual(expect.any(String))
  })

  it('очищает все поля после clearScene', () => {
    const scene: PointCloudSceneData = {
      kind: 'point_cloud',
      format: 'ply',
      positions: new Float32Array([1, 2, 3]),
      overviewPositions: new Float32Array(0),
    }

    usePointCloudViewerStore.getState().setScene(scene, 'cloud.ply')
    usePointCloudViewerStore.getState().clearScene()

    const state = usePointCloudViewerStore.getState()
    expect(state.scene).toBeNull()
    expect(state.fileName).toBeNull()
    expect(state.sceneId).toBeNull()
  })
})
