import type { PointCloudScene } from '@/entities/point-cloud'

import { computePointCloudBBoxCenter } from './compute-bbox-center'
import type { CuboidAnnotation } from '../model/types'

/**
 * Дефолтный cuboid для кнопки «Добавить бокс» и горячей клавиши N:
 * центр — по bbox сцены (или мировой ноль без сцены).
 */
export function createDefaultCuboid(scene: PointCloudScene | null): Omit<CuboidAnnotation, 'id'> {
  const center = scene === null ? [0, 0, 0] : computePointCloudBBoxCenter(scene)
  return {
    // Дефолтный класс — первый из seed-справочника (сортировка label ASC).
    classId: 'car',
    position: [center[0], center[1], center[2]],
    rotation: [0, 0, 0],
    scale: [2, 1, 1.5],
  }
}
