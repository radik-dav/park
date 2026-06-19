import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

import type { SceneAnnotationExportItem } from '../model/map-cuboids-to-scene-export'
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

  it('скачивает JSON с аннотациями сцены по нажатию «Экспорт JSON»', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        format: 'ply',
        points: [{ x: 0, y: 0, z: 0 }],
      },
      'demo.ply'
    )
    useCuboidAnnotationStore.getState().addCuboid({
      className: 'Транспорт',
      position: [1, 2, 3],
      rotation: [0, 0, 0],
      scale: [2, 1, 1],
    })

    render(<ExportAnnotationButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт JSON' }))

    expect(downloadJsonFileMock).toHaveBeenCalledTimes(1)
    const [payload, fileName] = downloadJsonFileMock.mock.calls[0] ?? []
    expect(fileName).toBe('demo_annotations.json')
    expect(payload).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          class: 'Транспорт',
          position: [1, 2, 3],
          rotation: [0, 0, 0],
          size: [2, 1, 1],
        }),
      ])
    )
    expect(() => JSON.parse(JSON.stringify(payload)) as SceneAnnotationExportItem[]).not.toThrow()
  })

  it('скачивает пустой массив если сцена загружена без аннотаций', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        format: 'pcd',
        points: [{ x: 0, y: 0, z: 0 }],
      },
      'empty.pcd'
    )

    render(<ExportAnnotationButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт JSON' }))

    expect(downloadJsonFileMock).toHaveBeenCalledWith([], 'empty_annotations.json')
  })

  it('не экспортирует без загруженной сцены', () => {
    render(<ExportAnnotationButton />)

    const button = screen.getByRole('button', { name: 'Экспорт JSON' })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(downloadJsonFileMock).not.toHaveBeenCalled()
  })
})
