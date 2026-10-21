export type PointCloudFormat = 'pcd' | 'ply' | 'las' | 'laz'

/**
 * Бинарный контракт WASM↔JS (ADR-022): координаты — плоский интерлив
 * x,y,z,x,y,z,…; буфер принадлежит JS (transferable для worker-парсинга #110).
 */
export interface PointCloudScene {
  format: PointCloudFormat
  positions: Float32Array
}

/** Число точек сцены: позиции идут тройками x,y,z. */
export function pointCount(scene: PointCloudScene): number {
  return scene.positions.length / 3
}
