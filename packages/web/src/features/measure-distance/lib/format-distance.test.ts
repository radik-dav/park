import { describe, expect, it } from 'vitest'

import { formatDistance } from './format-distance'

describe('formatDistance', () => {
  it('форматирует метры с двумя знаками', () => {
    expect(formatDistance(2.345)).toBe('2.35 м')
    expect(formatDistance(0)).toBe('0.00 м')
  })

  it('при ≥100 м округляет до целых', () => {
    expect(formatDistance(123.7)).toBe('124 м')
  })
})
