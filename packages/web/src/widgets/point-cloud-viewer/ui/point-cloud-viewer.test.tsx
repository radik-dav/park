import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { usePointCloudViewerStore } from '../model/use-point-cloud-viewer-store'
import { PointCloudViewer } from './point-cloud-viewer'

describe('PointCloudViewer', () => {
  beforeEach(() => {
    usePointCloudViewerStore.getState().clearScene()
  })

  it('рендерит полноэкранный контейнер канвы даже без сцены', () => {
    const { container } = render(<PointCloudViewer />)

    const root = container.firstElementChild
    expect(root).not.toBeNull()
    expect(root?.className).toContain('h-full')
    expect(root?.className).toContain('min-h-[320px]')
    // Метаданные сцены показывает AppStatusBar (см. widgets/app-shell), не viewer.
  })

  it('не падает при загруженной сцене в jsdom (WebGL недоступен)', () => {
    usePointCloudViewerStore.getState().setScene(
      {
        kind: 'point_cloud' as const,
        format: 'ply',
        positions: new Float32Array([1, 2, 3, 4, 5, 6]),
        overviewPositions: new Float32Array(0),
      },
      'test.ply'
    )

    const { container } = render(<PointCloudViewer />)
    expect(container.firstElementChild).not.toBeNull()
  })
})
