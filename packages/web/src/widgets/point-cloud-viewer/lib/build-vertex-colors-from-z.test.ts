import { describe, expect, it } from 'vitest'

import { buildVertexColorsFromPositions, readPositionsZRange } from './build-vertex-colors-from-z'

describe('buildVertexColorsFromPositions', () => {
  it('строит градиент от синего к красному по оси Z', () => {
    const positions = new Float32Array([0, 0, 0, 0, 0, 10])
    const colors = buildVertexColorsFromPositions(positions)

    expect(colors[0]).toBeCloseTo(0)
    expect(colors[2]).toBeCloseTo(1)

    expect(colors[3]).toBeCloseTo(1)
    expect(colors[5]).toBeCloseTo(0)
  })

  it('при одинаковой Z ставит средний оттенок', () => {
    const positions = new Float32Array([1, 2, 5, 3, 4, 5])
    const colors = buildVertexColorsFromPositions(positions)

    expect(colors[0]).toBeCloseTo(0.5)
    expect(colors[2]).toBeCloseTo(0.5)
    expect(colors[3]).toBeCloseTo(0.5)
    expect(colors[5]).toBeCloseTo(0.5)
  })

  it('возвращает пустой буфер при отсутствии точек', () => {
    expect(buildVertexColorsFromPositions(new Float32Array(0)).length).toBe(0)
  })

  it('использует внешний Z-range вместо локальной нормализации', () => {
    const colors = buildVertexColorsFromPositions(new Float32Array([0, 0, 5]), {
      min: 0,
      max: 20,
    })

    expect(colors[0]).toBeCloseTo(0.25)
    expect(colors[2]).toBeCloseTo(0.75)
  })
})

describe('readPositionsZRange', () => {
  it('читает общий диапазон Z и обрабатывает пустой буфер', () => {
    expect(readPositionsZRange(new Float32Array([0, 0, 10, 0, 0, -4, 0, 0, 20]))).toEqual({
      min: -4,
      max: 20,
    })
    expect(readPositionsZRange(new Float32Array(0))).toEqual({ min: 0, max: 0 })
  })
})
