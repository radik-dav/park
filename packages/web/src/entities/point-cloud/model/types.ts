export type PointCloudFormat = 'pcd' | 'ply' | 'las' | 'laz'

/**
 * Бинарный контракт WASM↔JS (ADR-022): координаты — плоский интерлив
 * x,y,z,x,y,z,…; буфер принадлежит JS (transferable для worker-парсинга #110).
 */
export interface PointCloudScene {
  format: PointCloudFormat
  positions: Float32Array
  /**
   * Обзорный LOD (ADR-023): октри-выборка ≤ POINT_CLOUD_OVERVIEW_POINT_BUDGET.
   * Пустой, если точек ≤ бюджета — тогда рендерить `positions`.
   */
  overviewPositions: Float32Array
}

/** Число точек сцены: позиции идут тройками x,y,z. */
export function pointCount(scene: PointCloudScene): number {
  // floor — страховка UI на случай нарушения инварианта кратности трём.
  return Math.floor(scene.positions.length / 3)
}
