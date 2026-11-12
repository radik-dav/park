import type { PointCloudLodNode } from '@/entities/point-cloud'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { createLodChunk } from './create-lod-chunk'

function makeNode(overrides: Partial<PointCloudLodNode> = {}): PointCloudLodNode {
  return {
    center: [0, 0, 0],
    halfSize: 1,
    offset: 0,
    pointCount: 5,
    renderPointCount: 3,
    subtreePointCount: 8,
    children: [],
    ...overrides,
  }
}

describe('createLodChunk', () => {
  it('использует общий Z-range и только render-префикс', () => {
    const positions = new Float32Array([0, 0, 0, 0, 0, 10, 0, 0, 20, 1, 1, 100, 1, 1, 110])
    const texture = new THREE.Texture()
    const points = createLodChunk({
      positions,
      node: makeNode(),
      nodeIndex: 2,
      zRange: { min: 0, max: 20 },
      basePointSize: 0.5,
      texture,
    })
    const position = points.geometry.getAttribute('position')
    const color = points.geometry.getAttribute('color')
    const material = points.material as THREE.PointsMaterial

    expect(position.count).toBe(3)
    expect(position.array.buffer).toBe(positions.buffer)
    expect(color.getX(0)).toBe(0)
    expect(color.getX(1)).toBe(0.5)
    expect(color.getX(2)).toBe(1)
    expect(material.size).toBeCloseTo(0.5 * Math.cbrt(8 / 3))
    expect(material.map).toBe(texture)
    expect(points.name).toBe('lod-chunk-2')
    expect(points.userData['lodNodeIndex']).toBe(2)

    points.geometry.dispose()
    material.dispose()
    texture.dispose()
  })
})
