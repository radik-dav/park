import type { PointCloudLodNode } from '@/entities/point-cloud'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { projectLodNodeSizePx, selectLodNodes } from './select-lod-nodes'

function makeNode(overrides: Partial<PointCloudLodNode> = {}): PointCloudLodNode {
  return {
    center: [0, 0, 0],
    halfSize: 1,
    offset: 0,
    pointCount: 1000,
    renderPointCount: 100,
    subtreePointCount: 1000,
    children: [],
    ...overrides,
  }
}

function makeCamera(depth: number): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 1000)
  camera.position.set(0, 0, depth)
  camera.updateMatrixWorld()
  return camera
}

function select(
  nodes: readonly PointCloudLodNode[],
  camera: THREE.PerspectiveCamera,
  budget = 2_000_000
) {
  camera.updateMatrixWorld()
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  )
  return selectLodNodes({ nodes, camera, frustum, viewportHeight: 800, budget })
}

function makeBinaryTree(): PointCloudLodNode[] {
  return [
    makeNode({ halfSize: 2, children: [1, 2] }),
    makeNode({ center: [-1, 0, 0], renderPointCount: 500 }),
    makeNode({ center: [1, 0, 0], renderPointCount: 500 }),
  ]
}

describe('projectLodNodeSizePx', () => {
  it('использует conservative camera-space depth', () => {
    const camera = makeCamera(10)
    const node = makeNode({ halfSize: 2 })
    const centerDepth = 10
    const expected = (4 * 800) / (2 * Math.tan(THREE.MathUtils.degToRad(55) / 2) * 8)

    expect(projectLodNodeSizePx(node, camera, 800)).toBeCloseTo(expected)
    expect(centerDepth - node.halfSize).toBe(8)
  })

  it('ограничивает depth near-plane для камеры внутри bbox', () => {
    const camera = makeCamera(0)
    const size = projectLodNodeSizePx(makeNode({ halfSize: 2 }), camera, 800)

    expect(Number.isFinite(size)).toBe(true)
    expect(size).toBeGreaterThan(0)
  })
})

describe('selectLodNodes', () => {
  it('приближение выбирает детей, а отдаление оставляет root', () => {
    const nodes = makeBinaryTree()

    expect(select(nodes, makeCamera(4))).toEqual({ nodeIndices: [1, 2], renderPointCount: 1000 })
    expect(select(nodes, makeCamera(300))).toEqual({ nodeIndices: [0], renderPointCount: 100 })
  })

  it('не учитывает невидимый child и полностью невидимый root', () => {
    const nodes = makeBinaryTree()
    nodes[2] = makeNode({ center: [100, 0, 0], renderPointCount: 500 })

    expect(select(nodes, makeCamera(4))).toEqual({ nodeIndices: [1], renderPointCount: 500 })
    expect(select([makeNode({ center: [100, 100, 100] })], makeCamera(4))).toEqual({
      nodeIndices: [],
      renderPointCount: 0,
    })
  })

  it('не заменяет parent, если дети не помещаются в budget', () => {
    expect(select(makeBinaryTree(), makeCamera(4), 500)).toEqual({
      nodeIndices: [0],
      renderPointCount: 100,
    })
  })

  it('пересматривает deferred candidate после отрицательной дельты другого refinement', () => {
    const nodes = [
      makeNode({ halfSize: 8, children: [1, 2] }),
      makeNode({ halfSize: 4, children: [3, 4] }),
      makeNode({ center: [0, 4, 0], halfSize: 2, renderPointCount: 500, children: [5, 6] }),
      makeNode({ renderPointCount: 500 }),
      makeNode({ renderPointCount: 500 }),
      makeNode({ renderPointCount: 50 }),
      makeNode({ renderPointCount: 50 }),
    ]

    expect(select(nodes, makeCamera(8), 1100)).toEqual({
      nodeIndices: [3, 4, 5, 6],
      renderPointCount: 1100,
    })
  })

  it('при равном sizePx сначала уточняет меньший node index', () => {
    const nodes = [
      makeNode({ halfSize: 4, children: [1, 2] }),
      makeNode({ center: [-1, 0, 0], halfSize: 2, children: [3] }),
      makeNode({ center: [1, 0, 0], halfSize: 2, children: [4] }),
      makeNode({ center: [-1, 0, 0], halfSize: 1, renderPointCount: 150 }),
      makeNode({ center: [1, 0, 0], halfSize: 1, renderPointCount: 150 }),
    ]

    expect(select(nodes, makeCamera(6), 250)).toEqual({
      nodeIndices: [2, 3],
      renderPointCount: 250,
    })
  })

  it('завершается на terminal без детей и отклоняет oversized root', () => {
    expect(select([makeNode()], makeCamera(1))).toEqual({ nodeIndices: [0], renderPointCount: 100 })
    expect(select([makeNode({ renderPointCount: 101 })], makeCamera(1), 100)).toEqual({
      nodeIndices: [],
      renderPointCount: 0,
    })
  })

  it('проходит single-octant chain до глубокого терминала', () => {
    const nodes = [
      makeNode({ halfSize: 4, children: [1] }),
      makeNode({ halfSize: 2, children: [2] }),
      makeNode({ halfSize: 1, renderPointCount: 500 }),
    ]

    expect(select(nodes, makeCamera(6))).toEqual({ nodeIndices: [2], renderPointCount: 500 })
  })

  it('учитывает oversized terminal только через renderPointCount', () => {
    const nodes = [
      makeNode({ halfSize: 4, children: [1] }),
      makeNode({ halfSize: 2, pointCount: 10_000_000, renderPointCount: 5000 }),
    ]

    expect(select(nodes, makeCamera(6), 1000)).toEqual({ nodeIndices: [0], renderPointCount: 100 })
  })
})
