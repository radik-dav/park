import type { ImageSceneData, PointCloudSceneData } from '@/entities/scene'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

  it('закрывает заменённый bitmap после следующего кадра', () => {
    const animationFrames: FrameRequestCallback[] = []
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => animationFrames.push(callback))
    )
    const close = vi.fn()
    const firstScene: ImageSceneData = {
      kind: 'image',
      image: { width: 1, height: 1, close },
      width: 1,
      height: 1,
    }
    const secondScene: ImageSceneData = {
      ...firstScene,
      image: { width: 1, height: 1, close: vi.fn() },
    }
    usePointCloudViewerStore.getState().setScene(firstScene, 'first.png')

    usePointCloudViewerStore.getState().setScene(secondScene, 'second.png')

    expect(close).not.toHaveBeenCalled()
    animationFrames.shift()?.(0)
    expect(close).toHaveBeenCalledOnce()
  })

  it('закрывает bitmap после очистки сцены', () => {
    const animationFrames: FrameRequestCallback[] = []
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => animationFrames.push(callback))
    )
    const close = vi.fn()
    const scene: ImageSceneData = {
      kind: 'image',
      image: { width: 1, height: 1, close },
      width: 1,
      height: 1,
    }
    usePointCloudViewerStore.getState().setScene(scene, 'image.png')

    usePointCloudViewerStore.getState().clearScene()

    expect(close).not.toHaveBeenCalled()
    animationFrames.shift()?.(0)
    expect(close).toHaveBeenCalledOnce()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })
})
