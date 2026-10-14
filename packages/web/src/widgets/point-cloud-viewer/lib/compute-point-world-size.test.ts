import { describe, expect, it } from 'vitest'

import {
  FALLBACK_POINT_WORLD_SIZE,
  POINT_SIZE_SCENE_FRACTION,
  computePointWorldSize,
} from './compute-point-world-size'

describe('computePointWorldSize', () => {
  it('возвращает долю радиуса сцены', () => {
    expect(computePointWorldSize(30)).toBeCloseTo(30 / POINT_SIZE_SCENE_FRACTION)
    expect(computePointWorldSize(0.6)).toBeCloseTo(0.6 / POINT_SIZE_SCENE_FRACTION)
  })

  it('масштабируется вместе со сценой', () => {
    const smallScene = computePointWorldSize(1)
    const largeScene = computePointWorldSize(1000)
    expect(largeScene / smallScene).toBeCloseTo(1000)
  })

  it('возвращает запасной размер для нулевого радиуса', () => {
    expect(computePointWorldSize(0)).toBe(FALLBACK_POINT_WORLD_SIZE)
  })

  it('возвращает запасной размер для отрицательного и нечислового радиуса', () => {
    expect(computePointWorldSize(-5)).toBe(FALLBACK_POINT_WORLD_SIZE)
    expect(computePointWorldSize(Number.NaN)).toBe(FALLBACK_POINT_WORLD_SIZE)
    expect(computePointWorldSize(Number.POSITIVE_INFINITY)).toBe(FALLBACK_POINT_WORLD_SIZE)
  })
})
