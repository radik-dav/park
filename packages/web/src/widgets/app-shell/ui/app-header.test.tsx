import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { useImageAnnotationStore } from '@/widgets/image-viewer'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

import { AppHeader } from './app-header'

const props = {
  isSidebarVisible: true,
  onToggleSidebar: vi.fn(),
  view: 'editor' as const,
  onToggleView: vi.fn(),
}

describe('AppHeader annotation history', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
    useImageAnnotationStore.getState().clearAll()
    usePointCloudViewerStore.getState().clearScene()
  })

  it('использует undo/redo image-сцены и передаёт snapshot в экспорт', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'image',
        image: { width: 100, height: 80, close: vi.fn() },
        width: 100,
        height: 80,
      },
      'scene.png'
    )
    useImageAnnotationStore.getState().addObject({
      classId: 'car',
      shape: { type: 'rect', rect: { x: 1, y: 2, width: 10, height: 20 } },
    })

    render(<AppHeader {...props} />)
    expect(screen.getByRole('button', { name: 'Экспорт COCO' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Экспорт YOLO' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Экспорт KITTI' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Экспорт nuScenes' })).not.toBeInTheDocument()
    const undo = screen.getByRole('button', { name: 'Отменить (Ctrl+Z)' })
    const redo = screen.getByRole('button', { name: 'Повторить (Ctrl+Shift+Z)' })

    expect(undo).toBeEnabled()
    expect(redo).toBeDisabled()
    fireEvent.click(undo)
    expect(useImageAnnotationStore.getState().objects).toHaveLength(0)
    expect(redo).toBeEnabled()
    fireEvent.click(redo)
    expect(useImageAnnotationStore.getState().objects).toHaveLength(1)
  })

  it('не использует image-историю для point-cloud-сцены', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'point_cloud',
        format: 'pcd',
        positions: new Float32Array([0, 0, 0]),
        overviewPositions: new Float32Array(0),
      },
      'scene.pcd'
    )
    useImageAnnotationStore.getState().addObject({
      classId: 'car',
      shape: { type: 'point', point: { x: 1, y: 2 } },
    })

    render(<AppHeader {...props} />)

    expect(screen.getByRole('button', { name: 'Экспорт KITTI' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Экспорт nuScenes' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Экспорт COCO' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Экспорт YOLO' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Отменить (Ctrl+Z)' })).toBeDisabled()
    expect(useImageAnnotationStore.getState().objects).toHaveLength(1)
  })
})
