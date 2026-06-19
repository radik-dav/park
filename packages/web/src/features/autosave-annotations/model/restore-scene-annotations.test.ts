import type { AnnotationDocumentForCuboids } from './map-annotation-v1-to-cuboids'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { loadAnnotations } from '../api/annotation-api'
import { restoreSceneAnnotations } from './restore-scene-annotations'

vi.mock('../api/annotation-api', () => ({
  loadAnnotations: vi.fn(),
}))

const loadAnnotationsMock = vi.mocked(loadAnnotations)

const persistedDocument: AnnotationDocumentForCuboids = {
  objects: [
    {
      id: 'saved-1',
      class: { label: 'Из HTTP API' },
      shape: {
        type: 'cuboid',
        cuboid: {
          center: { x: 0, y: 0, z: 0 },
          size: { x: 1, y: 1, z: 1 },
          rotation: {
            type: 'euler-xyz-radians',
            eulerXyz: { x: 0, y: 0, z: 0 },
          },
        },
      },
    },
  ],
}

interface DeferredDocument {
  resolve: (value: AnnotationDocumentForCuboids | null) => void
  promise: Promise<AnnotationDocumentForCuboids | null>
}

function createDeferredDocument(): DeferredDocument {
  let resolve!: (value: AnnotationDocumentForCuboids | null) => void
  const promise = new Promise<AnnotationDocumentForCuboids | null>((innerResolve) => {
    resolve = innerResolve
  })

  return { resolve, promise }
}

describe('restoreSceneAnnotations', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
    loadAnnotationsMock.mockReset()
  })

  it('подгружает cuboid из HTTP API для имени файла сцены', async () => {
    loadAnnotationsMock.mockResolvedValue(persistedDocument)
    const replaceCuboids = vi.fn((cuboids: readonly CuboidAnnotation[]) => {
      useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
    })

    const hydrated = await restoreSceneAnnotations('scene.pcd', { replaceCuboids })

    expect(loadAnnotationsMock).toHaveBeenCalledWith('scene.pcd')
    expect(replaceCuboids).toHaveBeenCalledTimes(1)
    expect(hydrated).toBe(true)
    expect(useCuboidAnnotationStore.getState().cuboids).toEqual([
      {
        id: 'saved-1',
        className: 'Из HTTP API',
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
    ])
  })

  it('оставляет пустой store если сохранения нет', async () => {
    loadAnnotationsMock.mockResolvedValue(null)
    const replaceCuboids = vi.fn()

    const hydrated = await restoreSceneAnnotations('new.ply', { replaceCuboids })

    expect(hydrated).toBe(false)
    expect(replaceCuboids).not.toHaveBeenCalled()
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
  })

  it('не подгружает аннотации другого файла при смене сцены', async () => {
    loadAnnotationsMock.mockResolvedValue(null)

    await restoreSceneAnnotations('other.ply', {
      replaceCuboids: (cuboids) => {
        useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
      },
    })

    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
  })

  it('игнорирует поздний ответ старой сцены после быстрого переключения', async () => {
    const firstRequest = createDeferredDocument()
    const secondRequest = createDeferredDocument()

    loadAnnotationsMock
      .mockImplementationOnce(() => firstRequest.promise)
      .mockImplementationOnce(() => secondRequest.promise)

    const replaceCuboids = vi.fn((cuboids: readonly CuboidAnnotation[]) => {
      useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
    })

    const firstRestore = restoreSceneAnnotations('scene-a.pcd', { replaceCuboids })
    const secondRestore = restoreSceneAnnotations('scene-b.pcd', { replaceCuboids })

    secondRequest.resolve({
      objects: [
        {
          id: 'b-1',
          class: { label: 'Сцена B' },
          shape: {
            type: 'cuboid',
            cuboid: {
              center: { x: 2, y: 0, z: 0 },
              size: { x: 1, y: 1, z: 1 },
              rotation: {
                type: 'euler-xyz-radians',
                eulerXyz: { x: 0, y: 0, z: 0 },
              },
            },
          },
        },
      ],
    })

    await expect(secondRestore).resolves.toBe(true)
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.className).toBe('Сцена B')

    firstRequest.resolve({
      objects: [
        {
          id: 'a-1',
          class: { label: 'Сцена A' },
          shape: {
            type: 'cuboid',
            cuboid: {
              center: { x: 1, y: 0, z: 0 },
              size: { x: 1, y: 1, z: 1 },
              rotation: {
                type: 'euler-xyz-radians',
                eulerXyz: { x: 0, y: 0, z: 0 },
              },
            },
          },
        },
      ],
    })

    await expect(firstRestore).resolves.toBe(false)
    expect(replaceCuboids).toHaveBeenCalledTimes(1)
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.className).toBe('Сцена B')
  })
})

describe('restoreSceneAnnotations with apply-scene-import', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
    loadAnnotationsMock.mockReset()
  })

  it('после импорта новой сцены восстанавливает только её ключ', async () => {
    const { applySuccessfulSceneImport } =
      await import('@/features/import-point-cloud/lib/apply-scene-import')
    loadAnnotationsMock.mockImplementation((sceneFileName: string) => {
      if (sceneFileName === 'beta.pcd') {
        return Promise.resolve({
          ...persistedDocument,
          scene: {
            id: 'beta-scene',
            name: 'beta',
            sourcePointCloud: {
              relativePath: 'beta.pcd',
              format: 'pcd',
            },
          },
          objects: [
            {
              ...persistedDocument.objects[0],
              id: 'beta-1',
              class: { label: 'Бета' },
            },
          ],
        })
      }

      return Promise.resolve({
        ...persistedDocument,
        scene: {
          id: 'alpha-scene',
          name: 'alpha',
          sourcePointCloud: {
            relativePath: 'alpha.pcd',
            format: 'pcd',
          },
        },
      })
    })

    const scene = { format: 'pcd' as const, points: [{ x: 0, y: 0, z: 0 }] }
    const setScene = vi.fn()

    applySuccessfulSceneImport(scene, 'beta.pcd', {
      resetCuboidMarkup: () => {
        useCuboidAnnotationStore.getState().clearAll()
      },
      setScene,
      clearScene: vi.fn(),
      restoreAnnotationsForScene: (fileName) => {
        void restoreSceneAnnotations(fileName, {
          replaceCuboids: (cuboids) => {
            useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
          },
        })
      },
    })

    await Promise.resolve()
    await Promise.resolve()

    expect(setScene).toHaveBeenCalledWith(scene, 'beta.pcd')
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.className).toBe('Бета')
  })
})
