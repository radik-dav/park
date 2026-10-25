import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

import { AppStatusBar } from './app-status-bar'

const demoScene = {
  kind: 'point_cloud' as const,
  format: 'pcd' as const,
  positions: new Float32Array([0, 0, 0]),
  overviewPositions: new Float32Array(0),
}

describe('AppStatusBar', () => {
  afterEach(() => {
    usePointCloudViewerStore.getState().clearScene()
  })

  it('без сцены показывает заглушку', () => {
    render(<AppStatusBar />)
    expect(screen.getByText('Сцена не загружена')).toBeInTheDocument()
  })

  it('со сценой показывает имя файла, формат и число точек', () => {
    usePointCloudViewerStore.getState().setScene(demoScene, 'demo-scene.pcd')
    render(<AppStatusBar />)

    expect(screen.getByText('demo-scene.pcd')).toBeInTheDocument()
    expect(screen.getByText('Формат: pcd')).toBeInTheDocument()
    expect(screen.getByText('Точек: 1')).toBeInTheDocument()
    expect(screen.getByText('Боксы: 0')).toBeInTheDocument()
  })
})
