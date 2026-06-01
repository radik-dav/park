import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { usePointCloudViewerStore } from '../model/use-point-cloud-viewer-store'
import { PointCloudViewer } from './point-cloud-viewer'

describe('PointCloudViewer', () => {
  beforeEach(() => {
    usePointCloudViewerStore.getState().clearScene()
  })

  it('показывает заглушку когда сцена не загружена', () => {
    render(<PointCloudViewer />)
    expect(screen.getByText('Сцена пока не загружена')).toBeInTheDocument()
  })

  it('показывает метаданные когда сцена загружена', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        format: 'ply',
        points: [
          { x: 1, y: 2, z: 3 },
          { x: 4, y: 5, z: 6 },
        ],
      },
      'test.ply'
    )

    render(<PointCloudViewer />)
    expect(screen.getByText('Формат: ply')).toBeInTheDocument()
    expect(screen.getByText('Точек: 2')).toBeInTheDocument()
  })
})
