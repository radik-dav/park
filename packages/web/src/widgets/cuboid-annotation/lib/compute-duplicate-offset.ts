import type { EulerRadiansTuple, Vec3Tuple } from '@/entities/cuboid-annotation'
import { Euler, Vector3 } from 'three'

/**
 * Смещение копии при дублировании (issue #56, ADR-018): вдоль локальной оси X
 * бокса на его ширину — копия встаёт вплотную рядом без пересечения.
 * Порядок Euler XYZ — как у `Object3D.rotation.set` в viewer.
 */
export function computeDuplicateOffset(rotation: EulerRadiansTuple, scaleX: number): Vec3Tuple {
  const width = scaleX > 0 ? scaleX : 1
  const offset = new Vector3(width, 0, 0).applyEuler(
    new Euler(rotation[0], rotation[1], rotation[2], 'XYZ')
  )
  return [offset.x, offset.y, offset.z]
}
