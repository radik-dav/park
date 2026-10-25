import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAnnotationClassesStore } from '@/features/annotation-classes'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

import { ExportKittiButton } from './export-kitti-button'

const downloadKittiFileMock = vi.fn<(content: string, fileName: string) => void>()

vi.mock('../model/download-kitti-file', () => ({
  downloadKittiFile: (content: string, fileName: string) => {
    downloadKittiFileMock(content, fileName)
  },
}))

describe('ExportKittiButton', () => {
  beforeEach(() => {
    downloadKittiFileMock.mockReset()
    useCuboidAnnotationStore.getState().clearAll()
    usePointCloudViewerStore.getState().clearScene()
    useAnnotationClassesStore.setState({ classes: [], status: 'ready' })
  })

  it('скачивает KITTI .txt с маппингом классов по нажатию', () => {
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

    render(<ExportKittiButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт KITTI' }))

    expect(downloadKittiFileMock).toHaveBeenCalledTimes(1)
    const [content, fileName] = downloadKittiFileMock.mock.calls[0] ?? []
    expect(fileName).toBe('demo_kitti.txt')
    expect(content).toBe('Car 0.00 0 0.00 0 0 0 0 1.50 2.00 4.00 1.00 2.00 0.00 0.00')
  })

  it('использует label справочника для неизвестного маппингу класса', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'point_cloud' as const,
        format: 'pcd',
        positions: new Float32Array([0, 0, 0]),
        overviewPositions: new Float32Array(0),
      },
      'demo.pcd'
    )
    useAnnotationClassesStore.setState({
      classes: [{ id: 'tram', label: 'Трамвай', color: '#aa00ff' }],
      status: 'ready',
    })
    useCuboidAnnotationStore.getState().addCuboid({
      classId: 'tram',
      position: [0, 0, 1],
      rotation: [0, 0, 0],
      scale: [2, 2, 2],
    })

    render(<ExportKittiButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт KITTI' }))

    const [content] = downloadKittiFileMock.mock.calls[0] ?? []
    expect(content?.startsWith('Трамвай ')).toBe(true)
  })

  it('скачивает пустой файл если аннотаций нет', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'point_cloud' as const,
        format: 'pcd',
        positions: new Float32Array([0, 0, 0]),
        overviewPositions: new Float32Array(0),
      },
      'empty.pcd'
    )

    render(<ExportKittiButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт KITTI' }))

    expect(downloadKittiFileMock).toHaveBeenCalledWith('', 'empty_kitti.txt')
  })

  it('не экспортирует без загруженной сцены', () => {
    render(<ExportKittiButton />)

    const button = screen.getByRole('button', { name: 'Экспорт KITTI' })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(downloadKittiFileMock).not.toHaveBeenCalled()
  })
})
