import type { PointCloudSceneData } from '@/entities/scene'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { applyFailedSceneImport, applySuccessfulSceneImport } from './apply-scene-import'

describe('applySceneImport session lifecycle', () => {
  const scene: PointCloudSceneData = {
    kind: 'point_cloud',
    format: 'pcd',
    positions: new Float32Array([0, 0, 0]),
    overviewPositions: new Float32Array(0),
  }

  it('при успешном импорте сбрасывает 2D/3D-разметку и устанавливает сцену', () => {
    const resetCuboidMarkup = vi.fn()
    const resetImageMarkup = vi.fn()
    const setScene = vi.fn()
    const clearScene = vi.fn()

    void applySuccessfulSceneImport(scene, 'scan.pcd', {
      resetCuboidMarkup,
      resetImageMarkup,
      setScene,
      clearScene,
    })

    expect(resetCuboidMarkup).toHaveBeenCalledTimes(1)
    expect(resetImageMarkup).toHaveBeenCalledTimes(1)
    expect(setScene).toHaveBeenCalledWith(scene, 'scan.pcd')
    expect(clearScene).not.toHaveBeenCalled()
  })

  it('вызывает restoreAnnotationsForScene после успешного импорта', () => {
    const restoreAnnotationsForScene = vi.fn()

    void applySuccessfulSceneImport(scene, 'scan.pcd', {
      resetCuboidMarkup: vi.fn(),
      resetImageMarkup: vi.fn(),
      setScene: vi.fn(),
      clearScene: vi.fn(),
      restoreAnnotationsForScene,
    })

    expect(restoreAnnotationsForScene).toHaveBeenCalledWith('scan.pcd')
  })

  it('при ошибке импорта сбрасывает 2D/3D-разметку и очищает сцену', () => {
    const resetCuboidMarkup = vi.fn()
    const resetImageMarkup = vi.fn()
    const setScene = vi.fn()
    const clearScene = vi.fn()

    applyFailedSceneImport({
      resetCuboidMarkup,
      resetImageMarkup,
      setScene,
      clearScene,
    })

    expect(resetCuboidMarkup).toHaveBeenCalledTimes(1)
    expect(resetImageMarkup).toHaveBeenCalledTimes(1)
    expect(clearScene).toHaveBeenCalledTimes(1)
    expect(setScene).not.toHaveBeenCalled()
  })
})

describe('applySceneImport (stores)', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
    usePointCloudViewerStore.getState().clearScene()
  })

  it('новый импорт сбрасывает cuboid-разметку предыдущей сессии', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'point_cloud' as const,
        format: 'pcd',
        positions: new Float32Array([0, 0, 0]),
        overviewPositions: new Float32Array(0),
      },
      'old.pcd'
    )
    useCuboidAnnotationStore.getState().addCuboid({
      classId: 'Старый',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    const nextScene: PointCloudSceneData = {
      kind: 'point_cloud',
      format: 'ply',
      positions: new Float32Array([1, 1, 1]),
      overviewPositions: new Float32Array(0),
    }

    void applySuccessfulSceneImport(nextScene, 'new.ply', {
      resetCuboidMarkup: () => {
        useCuboidAnnotationStore.getState().clearAll()
      },
      resetImageMarkup: vi.fn(),
      setScene: (scene, fileName) => {
        usePointCloudViewerStore.getState().setScene(scene, fileName)
      },
      clearScene: () => {
        usePointCloudViewerStore.getState().clearScene()
      },
    })

    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
    expect(usePointCloudViewerStore.getState().fileName).toBe('new.ply')
    expect(usePointCloudViewerStore.getState().scene).toEqual(nextScene)
  })
})
