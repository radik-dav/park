import type { PointCloudScene } from '@/entities/point-cloud'
import { describe, expect, it } from 'vitest'

import { buildLodView } from './build-lod-view'

function makeScene(positions: Float32Array, overviewPositions: Float32Array): PointCloudScene {
  return { format: 'pcd', positions, overviewPositions }
}

describe('buildLodView', () => {
  it('без обзорного буфера рендерит и пикает полные позиции', () => {
    const positions = new Float32Array([1, 2, 3, 4, 5, 6])
    const view = buildLodView(makeScene(positions, new Float32Array(0)))

    expect(view.isOverviewLod).toBe(false)
    expect(view.renderPositions).toBe(positions)
    expect(view.pickPositions).toBe(positions)
    expect(view.pointSizeScale).toBe(1)
  })

  it('при активном LOD рендерит обзорный буфер, а пикает полный', () => {
    const positions = new Float32Array(8 * 3)
    const overview = new Float32Array(3)
    const view = buildLodView(makeScene(positions, overview))

    expect(view.isOverviewLod).toBe(true)
    expect(view.renderPositions).toBe(overview)
    expect(view.pickPositions).toBe(positions)
  })

  it('корректирует размер точки коэффициентом (full/overview)^(1/3)', () => {
    const positions = new Float32Array(8 * 3)
    const overview = new Float32Array(3)
    const view = buildLodView(makeScene(positions, overview))

    expect(view.pointSizeScale).toBeCloseTo(Math.cbrt(8))
  })

  it('масштаб растёт с кратностью прореживания', () => {
    const positions = new Float32Array(64 * 3)
    const denseOverview = new Float32Array(8 * 3)
    const sparseOverview = new Float32Array(3)

    const dense = buildLodView(makeScene(positions, denseOverview))
    const sparse = buildLodView(makeScene(positions, sparseOverview))

    expect(sparse.pointSizeScale).toBeGreaterThan(dense.pointSizeScale)
    expect(dense.pointSizeScale).toBeCloseTo(Math.cbrt(8))
    expect(sparse.pointSizeScale).toBeCloseTo(Math.cbrt(64))
  })
})
