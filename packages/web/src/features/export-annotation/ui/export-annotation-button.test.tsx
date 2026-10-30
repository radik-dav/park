import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

import { ExportAnnotationButton } from './export-annotation-button'

const downloadJsonFileMock = vi.fn<(data: unknown, fileName: string) => void>()

vi.mock('../model/download-json-file', () => ({
  downloadJsonFile: (data: unknown, fileName: string) => {
    downloadJsonFileMock(data, fileName)
  },
}))

describe('ExportAnnotationButton', () => {
  beforeEach(() => {
    downloadJsonFileMock.mockReset()
    useCuboidAnnotationStore.getState().clearAll()
    usePointCloudViewerStore.getState().clearScene()
  })

  it('скачивает документ v2 с аннотациями сцены по нажатию «Экспорт JSON»', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'point_cloud' as const,
        format: 'ply',
        positions: new Float32Array([0, 0, 0]),
        overviewPositions: new Float32Array(0),
      },
      'demo.ply'
    )
    useCuboidAnnotationStore.getState().addCuboid({
      classId: 'Транспорт',
      position: [1, 2, 3],
      rotation: [0, 0, 0],
      scale: [2, 1, 1],
    })

    render(<ExportAnnotationButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт JSON' }))

    expect(downloadJsonFileMock).toHaveBeenCalledTimes(1)
    const [payload, fileName] = downloadJsonFileMock.mock.calls[0] ?? []
    expect(fileName).toBe('demo_annotations.json')
    expect(payload).toMatchObject({
      formatVersion: '2.0.0',
      scene: {
        id: 'demo.ply',
        sourcePointCloud: { relativePath: 'demo.ply', format: 'ply' },
      },
      objects: [
        {
          class: { label: 'Транспорт' },
          shape: {
            type: 'cuboid',
            cuboid: {
              center: { x: 1, y: 2, z: 3 },
              size: { x: 2, y: 1, z: 1 },
            },
          },
        },
      ],
    })
    expect(() => JSON.parse(JSON.stringify(payload)) as unknown).not.toThrow()
  })

  it('скачивает пустой документ v2 если сцена загружена без аннотаций', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'point_cloud' as const,
        format: 'pcd',
        positions: new Float32Array([0, 0, 0]),
        overviewPositions: new Float32Array(0),
      },
      'empty.pcd'
    )

    render(<ExportAnnotationButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт JSON' }))

    expect(downloadJsonFileMock).toHaveBeenCalledWith(
      expect.objectContaining({ formatVersion: '2.0.0', objects: [] }),
      'empty_annotations.json'
    )
  })

  it('не экспортирует без загруженной сцены', () => {
    render(<ExportAnnotationButton />)

    const button = screen.getByRole('button', { name: 'Экспорт JSON' })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(downloadJsonFileMock).not.toHaveBeenCalled()
  })

  it('сохраняет restore payload при редактировании и удалении cuboids', async () => {
    const sourceDocument = {
      formatVersion: '2.0.0' as const,
      scene: {
        id: 'preserved-scene',
        name: 'Исходная сцена',
        sourcePointCloud: { relativePath: 'preserved.pcd', format: 'pcd' },
        metadata: { lengthUnit: 'cm' as const, upAxis: '-y' as const, sensor: 'lidar-64' },
      },
      classDefinitions: [
        { id: 'car', label: 'Автомобиль', color: '#3b82f6' },
        { id: 'unused', label: 'Неиспользуемый класс' },
      ],
      tags: ['night'],
      objects: [
        {
          id: 'edited',
          class: { id: 'car' },
          attributes: { confidence: 0.8 },
          timestamps: { createdAt: '2026-01-01T00:00:00Z' },
          shape: {
            type: 'cuboid' as const,
            cuboid: {
              center: { x: 0, y: 0, z: 0 },
              size: { x: 1, y: 1, z: 1 },
              rotation: {
                type: 'euler-xyz-radians' as const,
                eulerXyz: { x: 0, y: 0, z: 0 },
              },
            },
          },
        },
        {
          id: 'deleted',
          class: { id: 'car' },
          shape: {
            type: 'cuboid' as const,
            cuboid: {
              center: { x: 2, y: 2, z: 2 },
              size: { x: 1, y: 1, z: 1 },
              rotation: {
                type: 'euler-xyz-radians' as const,
                eulerXyz: { x: 0, y: 0, z: 0 },
              },
            },
          },
        },
        {
          id: 'quaternion',
          class: { id: 'car' },
          shape: {
            type: 'cuboid' as const,
            cuboid: {
              center: { x: 3, y: 3, z: 3 },
              size: { x: 1, y: 1, z: 1 },
              rotation: {
                type: 'quaternion-wxyz' as const,
                wxyz: { w: 1, x: 0, y: 0, z: 0 },
              },
            },
          },
        },
        {
          id: 'rect',
          class: { id: 'unused' },
          attributes: { source: 'external' },
          shape: {
            type: 'rect' as const,
            rect: { x: 1, y: 2, width: 30, height: 40 },
          },
        },
      ],
    }
    loadAnnotationsMock.mockResolvedValue(sourceDocument)
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'point_cloud',
        format: 'pcd',
        positions: new Float32Array([0, 0, 0]),
        overviewPositions: new Float32Array(0),
      },
      'preserved.pcd'
    )
    const { restoreSceneAnnotations } =
      await import('@/features/autosave-annotations/model/restore-scene-annotations')
    await restoreSceneAnnotations('preserved.pcd', {
      replaceCuboids: (cuboids) => {
        useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
      },
    })
    useCuboidAnnotationStore.getState().updateCuboidTransform('edited', {
      position: [10, 20, 30],
    })
    useCuboidAnnotationStore.getState().removeCuboid('deleted')

    render(<ExportAnnotationButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт JSON' }))

    const [payload] = downloadJsonFileMock.mock.calls[0] ?? []
    expect(payload).toMatchObject({
      scene: sourceDocument.scene,
      classDefinitions: sourceDocument.classDefinitions,
      tags: ['night'],
      objects: [
        {
          id: 'edited',
          attributes: { confidence: 0.8 },
          timestamps: { createdAt: '2026-01-01T00:00:00Z' },
          shape: { cuboid: { center: { x: 10, y: 20, z: 30 } } },
        },
        sourceDocument.objects[2],
        sourceDocument.objects[3],
      ],
    })
    expect(payload).not.toMatchObject({ objects: [{ id: 'deleted' }] })
  })

  it('экспортирует image snapshot с формами и тегами', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'image',
        image: { width: 100, height: 80, close: vi.fn() },
        width: 100,
        height: 80,
      },
      'scene.png'
    )

    render(
      <ExportAnnotationButton
        imageSnapshot={{
          objects: [
            {
              id: 'rect',
              classId: 'car',
              shape: { type: 'rect', rect: { x: 1, y: 2, width: 10, height: 20 } },
            },
          ],
          tags: ['road'],
        }}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт JSON' }))

    expect(downloadJsonFileMock).toHaveBeenCalledTimes(1)
    const [payload, fileName] = downloadJsonFileMock.mock.calls[0] ?? []
    expect(fileName).toBe('scene.png_annotations.json')
    expect(payload).toMatchObject({
      formatVersion: '2.0.0',
      scene: {
        id: 'scene.png',
        sourceImage: { relativePath: 'scene.png', width: 100, height: 80 },
      },
      objects: [
        {
          id: 'rect',
          class: { label: 'car' },
          shape: { type: 'rect', rect: { x: 1, y: 2, width: 10, height: 20 } },
        },
      ],
      tags: ['road'],
    })
  })
})

const loadAnnotationsMock = vi.hoisted(() => vi.fn())

vi.mock('@/features/autosave-annotations/api/annotation-api', () => ({
  loadAnnotations: loadAnnotationsMock,
}))

vi.mock('@/features/annotation-classes', () => ({
  useAnnotationClassesStore: {
    getState: () => ({
      classes: [],
      ensureClassForLabel: vi.fn().mockResolvedValue(null),
      ensureClassFromDefinition: vi.fn().mockResolvedValue(undefined),
    }),
  },
}))
