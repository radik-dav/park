import type { AnnotationDocumentForCuboids } from './map-annotation-v2-to-cuboids'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { loadAnnotations } from '../api/annotation-api'
import { restoreSceneAnnotations } from './restore-scene-annotations'

vi.mock('../api/annotation-api', () => ({
  loadAnnotations: vi.fn(),
}))

// Справочник классов мокаем: регистрация «не удалась» → classId остаётся сырым label.
const ensureClassForLabelMock = vi.fn<(label: string) => Promise<string | null>>()
const ensureClassFromDefinitionMock =
  vi.fn<(definition: { id: string; label: string; color?: string }) => Promise<void>>()

vi.mock('@/features/annotation-classes', () => ({
  useAnnotationClassesStore: {
    getState: () => ({
      ensureClassForLabel: ensureClassForLabelMock,
      ensureClassFromDefinition: ensureClassFromDefinitionMock,
    }),
  },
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
    ensureClassForLabelMock.mockReset().mockResolvedValue(null)
    ensureClassFromDefinitionMock.mockReset().mockResolvedValue(undefined)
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
        classId: 'Из HTTP API',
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
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.classId).toBe('Сцена B')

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

    await expect(firstRestore).resolves.toBeNull()
    expect(replaceCuboids).toHaveBeenCalledTimes(1)
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.classId).toBe('Сцена B')
  })

  it('восстанавливает image objects/tags отдельно от cuboids', async () => {
    loadAnnotationsMock.mockResolvedValue({
      formatVersion: '2.0.0',
      scene: {
        id: 'image',
        sourceImage: { relativePath: 'image.png', width: 100, height: 80 },
      },
      classDefinitions: [{ id: 'car', label: 'Автомобиль', color: '#ff0000' }],
      tags: ['road'],
      objects: [
        {
          id: 'rect',
          class: { id: 'car' },
          shape: { type: 'rect', rect: { x: 1, y: 2, width: 10, height: 20 } },
        },
      ],
    })
    const replaceCuboids = vi.fn()
    const replaceImageAnnotations = vi.fn()

    const hydrated = await restoreSceneAnnotations('image.png', {
      replaceCuboids,
      replaceImageAnnotations,
    })

    expect(hydrated).toBe(true)
    expect(replaceCuboids).not.toHaveBeenCalled()
    expect(replaceImageAnnotations).toHaveBeenCalledWith({
      objects: [
        {
          id: 'rect',
          classId: 'car',
          shape: { type: 'rect', rect: { x: 1, y: 2, width: 10, height: 20 } },
        },
      ],
      tags: ['road'],
    })
    expect(ensureClassFromDefinitionMock).toHaveBeenCalledWith({
      id: 'car',
      label: 'Автомобиль',
      color: '#ff0000',
    })
  })

  it('разрешает image label refs перед атомарным restore', async () => {
    ensureClassForLabelMock.mockResolvedValue('generated-class')
    loadAnnotationsMock.mockResolvedValue({
      formatVersion: '2.0.0',
      scene: {
        id: 'image',
        sourceImage: { relativePath: 'image.png', width: 100, height: 80 },
      },
      objects: [
        {
          id: 'point',
          class: { label: 'Дефект' },
          shape: { type: 'point', point: { x: 4, y: 5 } },
        },
      ],
    })
    const replaceImageAnnotations = vi.fn()

    await restoreSceneAnnotations('image.png', {
      replaceCuboids: vi.fn(),
      replaceImageAnnotations,
    })

    expect(ensureClassForLabelMock).toHaveBeenCalledWith('Дефект')
    expect(replaceImageAnnotations).toHaveBeenCalledWith({
      objects: [
        {
          id: 'point',
          classId: 'generated-class',
          shape: { type: 'point', point: { x: 4, y: 5 } },
        },
      ],
      tags: [],
    })
  })
})

describe('restoreSceneAnnotations with apply-scene-import', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
    loadAnnotationsMock.mockReset()
    ensureClassForLabelMock.mockReset().mockResolvedValue(null)
    ensureClassFromDefinitionMock.mockReset().mockResolvedValue(undefined)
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

    const scene = {
      kind: 'point_cloud' as const,
      format: 'pcd' as const,
      positions: new Float32Array([0, 0, 0]),
      overviewPositions: new Float32Array(0),
    }
    const setScene = vi.fn()

    void applySuccessfulSceneImport(scene, 'beta.pcd', {
      resetCuboidMarkup: () => {
        useCuboidAnnotationStore.getState().clearAll()
      },
      resetImageMarkup: vi.fn(),
      setScene,
      clearScene: vi.fn(),
      restoreAnnotationsForScene: (fileName) =>
        restoreSceneAnnotations(fileName, {
          replaceCuboids: (cuboids) => {
            useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
          },
        }),
    })

    await Promise.resolve()
    await Promise.resolve()
    // Restore теперь асинхронно регистрирует классы — микротасков больше двух,
    // поэтому дожидаемся macrotask-цикла, чтобы вся цепочка завершилась.
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })

    expect(setScene).toHaveBeenCalledWith(scene, 'beta.pcd')
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.classId).toBe('Бета')
  })
})

describe('restoreSceneAnnotations: регистрация классов (issue #53)', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
    loadAnnotationsMock.mockReset()
    ensureClassForLabelMock.mockReset().mockResolvedValue(null)
    ensureClassFromDefinitionMock.mockReset().mockResolvedValue(undefined)
  })

  it('ссылка {id} восстанавливается без регистрации', async () => {
    loadAnnotationsMock.mockResolvedValue({
      objects: [
        {
          id: 'obj-1',
          class: { id: 'car' },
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
    })

    const hydrated = await restoreSceneAnnotations('scene.pcd', {
      replaceCuboids: (cuboids) => {
        useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
      },
    })

    expect(hydrated).toBe(true)
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.classId).toBe('car')
    expect(ensureClassForLabelMock).not.toHaveBeenCalled()
    expect(ensureClassFromDefinitionMock).not.toHaveBeenCalled()
  })

  it('свободный label авто-регистрируется, cuboid получает classId', async () => {
    ensureClassForLabelMock.mockResolvedValue('tram')
    loadAnnotationsMock.mockResolvedValue(persistedDocument)

    await restoreSceneAnnotations('scene.pcd', {
      replaceCuboids: (cuboids) => {
        useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
      },
    })

    expect(ensureClassForLabelMock).toHaveBeenCalledWith('Из HTTP API')
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.classId).toBe('tram')
  })

  it('одинаковые label регистрируются один раз', async () => {
    ensureClassForLabelMock.mockResolvedValue('tram')
    const double = {
      objects: [
        { ...persistedDocument.objects[0], id: 'obj-1' },
        { ...persistedDocument.objects[0], id: 'obj-2' },
      ],
    }
    loadAnnotationsMock.mockResolvedValue(double)

    await restoreSceneAnnotations('scene.pcd', {
      replaceCuboids: (cuboids) => {
        useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
      },
    })

    expect(ensureClassForLabelMock).toHaveBeenCalledTimes(1)
    expect(useCuboidAnnotationStore.getState().cuboids.map((cuboid) => cuboid.classId)).toEqual([
      'tram',
      'tram',
    ])
  })

  it('документные classDefinitions регистрируются в справочнике', async () => {
    loadAnnotationsMock.mockResolvedValue({
      classDefinitions: [
        { id: 'tram', label: 'Трамвай', color: '#aa00ff' },
        { id: 'sign', label: 'Знак' },
      ],
      objects: [
        {
          ...persistedDocument.objects[0],
          class: { id: 'tram' },
        },
      ],
    })

    await restoreSceneAnnotations('scene.pcd', {
      replaceCuboids: (cuboids) => {
        useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
      },
    })

    expect(ensureClassFromDefinitionMock).toHaveBeenCalledTimes(2)
    expect(ensureClassFromDefinitionMock).toHaveBeenCalledWith({
      id: 'tram',
      label: 'Трамвай',
      color: '#aa00ff',
    })
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.classId).toBe('tram')
  })
})
