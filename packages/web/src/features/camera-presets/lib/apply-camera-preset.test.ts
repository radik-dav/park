import { describe, expect, it } from 'vitest'

import { computePresetCameraPosition } from './apply-camera-preset'

describe('computePresetCameraPosition', () => {
  const target: readonly [number, number, number] = [10, 20, 5]

  it('top ставит камеру над целью на той же дистанции', () => {
    const [x, y, z] = computePresetCameraPosition('top', target, 30)

    expect(x).toBeCloseTo(10)
    expect(y).toBeCloseTo(20, 3)
    expect(z).toBeCloseTo(35)
    expect(y).toBeLessThan(20) // эпсилон-сдвиг против вырождения up-вектора
  })

  it('front ставит камеру перед целью (-Y)', () => {
    const [x, y, z] = computePresetCameraPosition('front', target, 12)

    expect(x).toBeCloseTo(10)
    expect(y).toBeCloseTo(8)
    expect(z).toBeCloseTo(5)
  })

  it('side ставит камеру сбоку (+X)', () => {
    const [x, y, z] = computePresetCameraPosition('side', target, 7)

    expect(x).toBeCloseTo(17)
    expect(y).toBeCloseTo(20)
    expect(z).toBeCloseTo(5)
  })

  it('сохраняет дистанцию до цели', () => {
    for (const preset of ['top', 'front', 'side'] as const) {
      const [x, y, z] = computePresetCameraPosition(preset, target, 42)
      const distance = Math.hypot(x - 10, y - 20, z - 5)
      expect(distance).toBeCloseTo(42)
    }
  })
})
