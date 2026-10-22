import type { PointCloudScene } from '@/entities/point-cloud'

/**
 * Буферы вьювера при обзорном LOD (ADR-023).
 *
 * Вынесено из point-cloud-viewer.tsx в чистую функцию: выбор буфера и
 * коррекция размера точки тестируются без WebGL.
 */
export interface LodViewBuffers {
  /** Что рендерим: обзорная выборка при активном LOD, иначе полные позиции. */
  renderPositions: Float32Array
  /** По чему бьёт raycaster (пикинг/измерение): всегда полные позиции. */
  pickPositions: Float32Array
  /** Активен ли обзорный LOD (сцена больше бюджета, WASM отдал выборку). */
  isOverviewLod: boolean
  /**
   * Множитель размера точки при активном LOD: при прореживании в N раз
   * среднее расстояние между точками растёт как N^(1/3), поэтому точку
   * увеличиваем настолько же, иначе сцена выглядит «дырявой». Без LOD — 1.
   */
  pointSizeScale: number
}

export function buildLodView(scene: PointCloudScene): LodViewBuffers {
  const isOverviewLod = scene.overviewPositions.length > 0

  if (!isOverviewLod) {
    return {
      renderPositions: scene.positions,
      pickPositions: scene.positions,
      isOverviewLod: false,
      pointSizeScale: 1,
    }
  }

  const fullCount = scene.positions.length / 3
  // isOverviewLod гарантирует overviewPositions.length > 0 → count ≥ 1.
  const overviewCount = scene.overviewPositions.length / 3
  const pointSizeScale = Math.cbrt(fullCount / overviewCount)

  return {
    renderPositions: scene.overviewPositions,
    pickPositions: scene.positions,
    isOverviewLod: true,
    pointSizeScale,
  }
}
