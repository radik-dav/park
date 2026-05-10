/**
 * Строит RGB по нормализованной высоте Z: низ — синий (0,0,1), верх — красный (1,0,0).
 */
export function buildVertexColorsFromPositions(positions: Float32Array): Float32Array {
  const count = positions.length / 3
  const colors = new Float32Array(count * 3)

  if (count === 0) {
    return colors
  }

  let zMin = Number.POSITIVE_INFINITY
  let zMax = Number.NEGATIVE_INFINITY
  for (let pi = 0; pi < count; pi++) {
    const zi = pi * 3 + 2
    const z = positions[zi]
    if (z === undefined) {
      continue
    }
    if (z < zMin) zMin = z
    if (z > zMax) zMax = z
  }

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
