export interface ZRange {
  min: number
  max: number
}

export function readPositionsZRange(positions: Float32Array): ZRange {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (let offset = 2; offset < positions.length; offset += 3) {
    const z = positions[offset]
    if (z === undefined) continue
    min = Math.min(min, z)
    max = Math.max(max, z)
  }
  return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : { min: 0, max: 0 }
}

/**
 * Строит RGB по нормализованной высоте Z: низ — синий (0,0,1), верх — красный (1,0,0).
 */
export function buildVertexColorsFromPositions(
  positions: Float32Array,
  sharedRange?: ZRange
): Float32Array {
  const count = positions.length / 3
  const colors = new Float32Array(count * 3)

  if (count === 0) {
    return colors
  }

  const { min: zMin, max: zMax } = sharedRange ?? readPositionsZRange(positions)
  const span = zMax - zMin
  const uniformZ = span < 1e-9

  for (let pi = 0; pi < count; pi++) {
    const zi = pi * 3 + 2
    const z = positions[zi]
    if (z === undefined) {
      continue
    }
    const t = uniformZ ? 0.5 : (z - zMin) / span
    const base = pi * 3
    colors[base] = t
    colors[base + 1] = 0
    colors[base + 2] = 1 - t
  }

  return colors
}
