import { describe, expect, it } from 'vitest'

import { buildVertexColorsFromPositions } from './build-vertex-colors-from-z'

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
})
