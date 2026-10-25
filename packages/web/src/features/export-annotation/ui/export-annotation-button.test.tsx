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
})
