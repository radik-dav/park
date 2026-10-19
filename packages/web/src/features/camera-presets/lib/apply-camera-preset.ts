import type { CameraPreset } from '../model/use-camera-presets-store'

/**
 * Единичные направления от цели к камере для z-up сцены (ADR-018).
 * У top небольшой сдвиг по -Y, чтобы up-вектор (0,0,1) не вырождался.
 */
const PRESET_DIRECTIONS: Record<CameraPreset, readonly [number, number, number]> = {
  top: [0, -1e-6, 1],
  front: [0, -1, 0],
  side: [1, 0, 0],
}

/**
 * Позиция камеры для пресета: цель + направление × дистанция (дистанция до
 * цели сохраняется, меняется только угол обзора).
 */
export function computePresetCameraPosition(
  preset: CameraPreset,
  target: readonly [number, number, number],
  distance: number
): [number, number, number] {
  const [dx, dy, dz] = PRESET_DIRECTIONS[preset]
  const length = Math.hypot(dx, dy, dz)
  return [
    target[0] + (dx / length) * distance,
    target[1] + (dy / length) * distance,
    target[2] + (dz / length) * distance,
  ]
}
