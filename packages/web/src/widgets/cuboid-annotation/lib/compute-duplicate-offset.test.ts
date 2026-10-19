import { describe, expect, it } from 'vitest'

import { computeDuplicateOffset } from './compute-duplicate-offset'

describe('computeDuplicateOffset', () => {
  it('без поворота смещает по +X на ширину бокса', () => {
    const [dx, dy, dz] = computeDuplicateOffset([0, 0, 0], 4)

    expect(dx).toBeCloseTo(4)
    expect(dy).toBeCloseTo(0)
    expect(dz).toBeCloseTo(0)
  })

  it('при yaw=90° смещает по +Y (локальная ось X повёрнута)', () => {
    const [dx, dy, dz] = computeDuplicateOffset([0, 0, Math.PI / 2], 4)

    expect(dx).toBeCloseTo(0)
    expect(dy).toBeCloseTo(4)
    expect(dz).toBeCloseTo(0)
  })

  it('при scaleX=0 использует fallback 1 м', () => {
    const [dx, dy, dz] = computeDuplicateOffset([0, 0, 0], 0)

    expect(dx).toBeCloseTo(1)
    expect(dy).toBeCloseTo(0)
    expect(dz).toBeCloseTo(0)
  })
})
