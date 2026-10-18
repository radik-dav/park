import type { ClassDefinition } from '@/entities/annotation-class'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'

import { resolveKittiType } from './kitti-class-map'

const TWO_PI = Math.PI * 2

/**
 * Конверсия cuboid-аннотаций в KITTI label format (issue #54, ADR-016).
 *
 * Velodyne-конвенция (z-up lidar-фрейм):
 * - location — центр НИЖНЕЙ грани: z = pz − h/2;
 * - размеры h w l = sz sy sx;
 * - rotation_y = −yaw_z (у KITTI ось y направлена вниз), нормализация в (-π, π];
 * - rx/ry игнорируются — KITTI-боксы вертикальные.
 *
 * 2D-поля — заглушки (нет изображений/калибровки): truncated=0.00, occluded=0,
 * bbox=0 0 0 0, alpha=rotation_y.
 */
export function mapCuboidsToKitti(
  cuboids: readonly CuboidAnnotation[],
  classes: readonly ClassDefinition[]
): string {
  return cuboids.map((cuboid) => mapCuboidToKittiLine(cuboid, classes)).join('\n')
}

function mapCuboidToKittiLine(
  cuboid: CuboidAnnotation,
  classes: readonly ClassDefinition[]
): string {
  const type = resolveKittiType(cuboid.classId, classes)
  const height = cuboid.scale[2]
  const width = cuboid.scale[1]
  const length = cuboid.scale[0]
  const bottomZ = cuboid.position[2] - height / 2
  const rotationY = normalizeAngle(-cuboid.rotation[2])

  return [
    type,
    '0.00', // truncated
    '0', // occluded
    formatNumber(rotationY), // alpha = rotation_y (камеры нет)
    '0 0 0 0', // bbox
    formatNumber(height),
    formatNumber(width),
    formatNumber(length),
    formatNumber(cuboid.position[0]),
    formatNumber(cuboid.position[1]),
    formatNumber(bottomZ),
    formatNumber(rotationY),
  ].join(' ')
}

/** Обертывание угла в (-π, π]. */
export function normalizeAngle(angle: number): number {
  const wrapped = ((angle % TWO_PI) + TWO_PI) % TWO_PI
  return wrapped > Math.PI ? wrapped - TWO_PI : wrapped
}

/** 2 знака после точки; «-0.00» не отдаём — парсерам безразлично, а диффам мешает. */
function formatNumber(value: number): string {
  const formatted = value.toFixed(2)
  return formatted === '-0.00' ? '0.00' : formatted
}
