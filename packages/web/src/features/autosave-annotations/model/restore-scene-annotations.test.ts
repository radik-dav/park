import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { buildAnnotationStorageKey } from './annotation-storage'
import { restoreSceneAnnotationsFromStorage } from './restore-scene-annotations'

const persistedCuboid: CuboidAnnotation = {
  id: 'saved-1',
  className: 'Из localStorage',
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
}

describe('restoreSceneAnnotationsFromStorage', () => {
  let storage: Storage

  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
    const map = new Map<string, string>()
    storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value)
      },
      removeItem: (key: string) => {
        map.delete(key)
      },
      clear: () => {
        map.clear()
      },
      key: () => null,
      length: 0,
    }
  })

  it('подгружает cuboid из localStorage для имени файла сцены', () => {
    storage.setItem(
      buildAnnotationStorageKey('scene.pcd'),
      JSON.stringify({ version: 1, cuboids: [persistedCuboid] })
    )

    const hydrated = restoreSceneAnnotationsFromStorage('scene.pcd', storage)
    expect(hydrated).toBe(true)
    expect(useCuboidAnnotationStore.getState().cuboids).toEqual([persistedCuboid])
  })

  it('оставляет пустой store если сохранения нет', () => {
    const hydrated = restoreSceneAnnotationsFromStorage('new.ply', storage)
    expect(hydrated).toBe(false)
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
  })

  it('не подгружает аннотации другого файла при смене сцены', () => {
    storage.setItem(
      buildAnnotationStorageKey('old.pcd'),
      JSON.stringify({ version: 1, cuboids: [persistedCuboid] })
    )

    restoreSceneAnnotationsFromStorage('other.ply', storage)

    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
  })
})

describe('restoreSceneAnnotationsFromStorage with apply-scene-import', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
  })

  it('после импорта новой сцены восстанавливает только её ключ', async () => {
    const { applySuccessfulSceneImport } =
      await import('@/features/import-point-cloud/lib/apply-scene-import')
    const { saveAnnotationsToStorage } = await import('./annotation-storage')

    const map = new Map<string, string>()
    const storage: Storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value)
      },
      removeItem: (key: string) => {
        map.delete(key)
      },
      clear: () => {
        map.clear()
      },
      key: () => null,
      length: 0,
    }

    saveAnnotationsToStorage('alpha.pcd', [persistedCuboid], storage)
    saveAnnotationsToStorage(
      'beta.pcd',
      [{ ...persistedCuboid, id: 'beta-1', className: 'Бета' }],
      storage
    )

    const scene = { format: 'pcd' as const, points: [{ x: 0, y: 0, z: 0 }] }
    const setScene = vi.fn()

    applySuccessfulSceneImport(scene, 'beta.pcd', {
      resetCuboidMarkup: () => {
        useCuboidAnnotationStore.getState().clearAll()
      },
      setScene,
      clearScene: vi.fn(),
      restoreAnnotationsForScene: (fileName) => {
        restoreSceneAnnotationsFromStorage(fileName, storage)
      },
    })

    expect(setScene).toHaveBeenCalledWith(scene, 'beta.pcd')
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.className).toBe('Бета')
  })
})
