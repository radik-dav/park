import type { PointCloudLodNode } from '@/entities/point-cloud'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { nearestPointOnRay } from './nearest-point-on-ray'

function makeNode(overrides: Partial<PointCloudLodNode> = {}): PointCloudLodNode {
  return {
    center: [0, 0, -5],
    halfSize: 20,
    offset: 0,
    pointCount: 1,
    renderPointCount: 1,
    subtreePointCount: 1,
    children: [],
    ...overrides,
  }
}

interface ReferenceOptions {
  nodes: readonly PointCloudLodNode[]
  positions: Float32Array
  origin?: THREE.Vector3
  direction?: THREE.Vector3
  threshold?: number
  near?: number
  far?: number
}

function assertMatchesReference(options: ReferenceOptions) {
  const origin = options.origin ?? new THREE.Vector3()
  const direction = options.direction ?? new THREE.Vector3(0, 0, -1)
  const threshold = options.threshold ?? 1
  const near = options.near ?? 0
  const far = options.far ?? 100
  const ray = new THREE.Ray(origin, direction.normalize())
  const hit = nearestPointOnRay({
    nodes: options.nodes,
    positions: options.positions,
    ray,
    threshold,
    near,
    far,
  })

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(options.positions, 3))
  const points = new THREE.Points(geometry, new THREE.PointsMaterial())
  const raycaster = new THREE.Raycaster(origin, direction, near, far)
  raycaster.params.Points.threshold = threshold
  const reference = raycaster.intersectObject(points, false)[0]

  expect(hit === null).toBe(reference === undefined)
  if (hit === null || reference === undefined) return null
  if (reference.index === undefined || reference.distanceToRay === undefined) {
    throw new Error('Reference point intersection неполон')
  }
  expect(hit.point.distanceTo(reference.point)).toBeLessThan(1e-6)
  expect(hit.sourceIndex).toBe(reference.index)
  expect(hit.distance).toBeCloseTo(reference.distance)
  expect(hit.distanceToRay).toBeCloseTo(reference.distanceToRay)
  expect(hit.sourcePoint.toArray()).toEqual(
    Array.from(options.positions.slice(hit.sourceIndex * 3, hit.sourceIndex * 3 + 3))
  )
  return hit
}

describe('nearestPointOnRay', () => {
  it('совпадает с full raycast и не пропускает собственные точки внутреннего узла', () => {
    const hit = assertMatchesReference({
      positions: new Float32Array([0, 0, -2, 0, 0, -5, 0, 0, -8]),
      nodes: [
        makeNode({ pointCount: 2, subtreePointCount: 3, children: [1] }),
        makeNode({ offset: 2 }),
      ],
    })

    expect(hit?.sourceIndex).toBe(0)
    expect(hit?.point.z).toBeCloseTo(-2)
  })

  it('использует строгий threshold и отклоняет равенство', () => {
    const positions = new Float32Array([1, 0, -5])
    const nodes = [makeNode()]
    assertMatchesReference({ positions, nodes, threshold: 1 })
    assertMatchesReference({ positions, nodes, threshold: 1.01 })
  })

  it('применяет near/far к projected distance', () => {
    const hit = assertMatchesReference({
      positions: new Float32Array([0, 0, -2, 0, 0, -5, 0, 0, -7]),
      nodes: [makeNode({ pointCount: 3, subtreePointCount: 3 })],
      near: 3,
      far: 6,
    })

    expect(hit?.point.z).toBeCloseTo(-5)
  })

  it('clamp источника за origin и projected point совпадают с Three', () => {
    const hit = assertMatchesReference({
      positions: new Float32Array([0, 0, 5]),
      nodes: [makeNode({ center: [0, 0, 5] })],
      threshold: 6,
    })

    expect(hit?.point.toArray()).toEqual([0, 0, 0])
    expect(hit?.sourcePoint.z).toBe(5)
  })

  it('сортирует по projected distance, а не Euclidean distance до sourcePoint', () => {
    const hit = assertMatchesReference({
      positions: new Float32Array([0, 0, -10, 6, 0, -5]),
      nodes: [makeNode({ pointCount: 2, subtreePointCount: 2 })],
      threshold: 6.1,
    })

    expect(hit?.sourceIndex).toBe(1)
    expect(hit?.point.z).toBeCloseTo(-5)
  })

  it('при равной distance выбирает меньший source index независимо от обхода узлов', () => {
    const hit = assertMatchesReference({
      positions: new Float32Array([0, 0, -5, 0, 0, -5, 0, 0, -5]),
      nodes: [
        makeNode({ offset: 2, children: [1, 2], subtreePointCount: 3 }),
        makeNode({ offset: 1 }),
        makeNode({ offset: 0 }),
      ],
    })

    expect(hit?.sourceIndex).toBe(0)
  })

  it('луч мимо дерева возвращает null', () => {
    const hit = assertMatchesReference({
      positions: new Float32Array([100, 100, 100]),
      nodes: [makeNode({ center: [100, 100, 100], halfSize: 1 })],
    })

    expect(hit).toBeNull()
  })

  it('ищет вне render-префикса oversized terminal по полному диапазону', () => {
    const positions = new Float32Array([
      20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 0, 0, -8,
    ])
    const hit = assertMatchesReference({
      positions,
      nodes: [
        makeNode({ pointCount: 3, subtreePointCount: 6, children: [1] }),
        makeNode({ offset: 3, pointCount: 3, renderPointCount: 1, subtreePointCount: 3 }),
      ],
    })

    expect(hit?.sourceIndex).toBe(5)
    expect(hit?.sourcePoint.z).toBe(-8)
  })

  it('находит крайнюю точку large-offset сцены в conservative bbox', () => {
    const hit = assertMatchesReference({
      positions: new Float32Array([100_000_000, 0, 0, 100_000_008, 0, 0]),
      nodes: [
        makeNode({
          center: [100_000_000, 0, 0],
          halfSize: 8,
          pointCount: 2,
          subtreePointCount: 2,
        }),
      ],
      origin: new THREE.Vector3(100_000_008, 0, 10),
      direction: new THREE.Vector3(0, 0, -1),
      threshold: 0.04,
    })

    expect(hit?.sourceIndex).toBe(1)
    expect(hit?.sourcePoint.x).toBe(100_000_008)
  })
})
