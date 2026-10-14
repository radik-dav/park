/**
 * Размер точки в мировых единицах от масштаба сцены (радиус bounding sphere).
 *
 * При sizeAttenuation: true параметр PointsMaterial.size — метры, а не пиксели,
 * поэтому фиксированное значение не может подходить сценам разного масштаба.
 * Доля radius/300: издалека облако читается сплошным, при приближении
 * распадается на отдельные точки (как в Potree).
 */
export const POINT_SIZE_SCENE_FRACTION = 300

/** Запасной размер для вырожденной сцены (пустая, все точки совпадают). */
export const FALLBACK_POINT_WORLD_SIZE = 0.01

export function computePointWorldSize(boundingRadius: number): number {
  if (!Number.isFinite(boundingRadius) || boundingRadius <= 0) {
    return FALLBACK_POINT_WORLD_SIZE
  }
  return boundingRadius / POINT_SIZE_SCENE_FRACTION
}
