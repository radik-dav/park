import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAnnotationClassesStore } from '@/features/annotation-classes'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

import { ExportNuscenesButton } from './export-nuscenes-button'

const downloadNuscenesZipMock = vi.fn<(content: Uint8Array, fileName: string) => void>()

vi.mock('../model/download-nuscenes-zip', () => ({
  downloadNuscenesZip: (content: Uint8Array, fileName: string) => {
    downloadNuscenesZipMock(content, fileName)
  },
}))

describe('ExportNuscenesButton', () => {
  beforeEach(() => {
    downloadNuscenesZipMock.mockReset()
    useCuboidAnnotationStore.getState().clearAll()
    usePointCloudViewerStore.getState().clearScene()
    useAnnotationClassesStore.setState({ classes: [], status: 'ready' })
  })

  it('скачивает nuScenes zip с именем сцены по нажатию', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'point_cloud' as const,
        format: 'pcd',
        positions: new Float32Array([0, 0, 0]),
        overviewPositions: new Float32Array(0),
      },
      'demo.pcd'
    )
    useCuboidAnnotationStore.getState().addCuboid({
      classId: 'car',
      position: [1, 2, 0.75],
      rotation: [0, 0, 0],
      scale: [4, 2, 1.5],
    })

    render(<ExportNuscenesButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт nuScenes' }))

    expect(downloadNuscenesZipMock).toHaveBeenCalledTimes(1)
    const [content, fileName] = downloadNuscenesZipMock.mock.calls[0] ?? []
    expect(fileName).toBe('demo_nuscenes.zip')
    expect(content).toBeInstanceOf(Uint8Array)
    expect(content?.length).toBeGreaterThan(0)
  })

  it('скачивает zip даже если аннотаций нет', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'point_cloud' as const,
        format: 'pcd',
        positions: new Float32Array([0, 0, 0]),
        overviewPositions: new Float32Array(0),
      },
      'empty.pcd'
    )

    render(<ExportNuscenesButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт nuScenes' }))

    expect(downloadNuscenesZipMock).toHaveBeenCalledTimes(1)
    const [, fileName] = downloadNuscenesZipMock.mock.calls[0] ?? []
    expect(fileName).toBe('empty_nuscenes.zip')
  })

  it('не экспортирует без загруженной сцены', () => {
    render(<ExportNuscenesButton />)

    const button = screen.getByRole('button', { name: 'Экспорт nuScenes' })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(downloadNuscenesZipMock).not.toHaveBeenCalled()
  })
})
