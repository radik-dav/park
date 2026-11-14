import type { PointCloudLodNode } from '@/entities/point-cloud'
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'

import { PointCloudLodChunkCache } from './lod-chunk-cache'

function makeNode(renderPointCount: number): PointCloudLodNode {
  return {
    center: [0, 0, 0],
    halfSize: 1,
    offset: 0,
    pointCount: renderPointCount,
    renderPointCount,
    subtreePointCount: renderPointCount,
    children: [],
  }
}

function makePoints(nodeIndex: number): THREE.Points {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3), 3))
  const points = new THREE.Points(geometry, new THREE.PointsMaterial())
  points.name = `lod-chunk-${String(nodeIndex)}`
  return points
}

interface SetupOptions {
  counts?: number[]
  cacheBudget?: number
  onCreate?: (nodeIndex: number) => void
}

function setup(options: SetupOptions = {}) {
  const counts = options.counts ?? [100, 100, 100, 100]
  const nodes = counts.map(makeNode)
  const scene = new THREE.Scene()
  const texture = new THREE.Texture()
  const created: THREE.Points[] = []
  const cache = new PointCloudLodChunkCache({
    scene,
    nodes,
    positions: new Float32Array(3),
    zRange: { min: 0, max: 1 },
    basePointSize: 1,
    texture,
    cacheBudget: options.cacheBudget ?? 4_000_000,
    createChunk: (_node, nodeIndex) => {
      options.onCreate?.(nodeIndex)
      const points = makePoints(nodeIndex)
      created.push(points)
      return points
    },
  })
  return { cache, scene, texture, created }
}

function sceneNames(scene: THREE.Scene): string[] {
  return scene.children.map((child) => child.name)
}

describe('PointCloudLodChunkCache', () => {
  it('атомарно коммитит новый набор и один раз считает общий active+pending узел', () => {
    const cacheRef: { current?: PointCloudLodChunkCache } = {}
    const { cache, scene } = setup({
      onCreate: (nodeIndex) => {
        if (nodeIndex === 2) {
          expect(cacheRef.current?.getMetrics()).toMatchObject({
            cachedPointCount: 200,
            activePointCount: 200,
            activeChunkCount: 2,
          })
          expect(sceneNames(scene)).toEqual(['lod-chunk-0', 'lod-chunk-1'])
        }
      },
    })
    cacheRef.current = cache
    cache.replaceActive([0, 1])
    cache.replaceActive([0, 2])

    expect(sceneNames(scene)).toEqual(['lod-chunk-0', 'lod-chunk-2'])
    expect(cache.getMetrics()).toMatchObject({
      cachedPointCount: 300,
      activePointCount: 200,
      activeChunkCount: 2,
    })
  })

  it('вытесняет inactive oldest-first и не превышает бюджет', () => {
    const { cache, scene, created } = setup({ counts: [2_000_000, 2_000_000, 2_000_000] })
    cache.replaceActive([0])
    const zero = created[0]
    if (zero === undefined) throw new Error('Первый чанк не создан')
    const zeroDispose = vi.spyOn(zero.geometry, 'dispose')
    cache.replaceActive([1])
    cache.replaceActive([2])

    expect(zeroDispose).toHaveBeenCalledOnce()
    expect(sceneNames(scene)).toEqual(['lod-chunk-2'])
    expect(cache.getMetrics().cachedPointCount).toBe(4_000_000)
  })

  it('откатывает созданные чанки и pending при исключении factory', () => {
    let fail = false
    const { cache, scene, created } = setup({
      onCreate: (nodeIndex) => {
        if (fail && nodeIndex === 3) throw new Error('injected chunk failure')
      },
    })
    cache.replaceActive([0, 1])
    const before = created.length
    fail = true

    expect(() => {
      cache.replaceActive([0, 2, 3])
    }).toThrow('injected chunk failure')

    expect(sceneNames(scene)).toEqual(['lod-chunk-0', 'lod-chunk-1'])
    expect(cache.getMetrics().activeChunkCount).toBe(2)
    expect(created.length).toBe(before + 1)
    expect(cache.getMetrics().cachedPointCount).toBe(200)
    fail = false
    cache.replaceActive([0, 2, 3])
    expect(cache.getMetrics().activeChunkCount).toBe(3)
  })

  it('не вытесняет active/pending и откатывается при нехватке бюджета', () => {
    const { cache, scene } = setup({ counts: [2_000_000, 2_000_000, 2_000_000] })
    cache.replaceActive([0, 1])

    expect(() => {
      cache.replaceActive([0, 2])
    }).toThrow('Недостаточный бюджет GPU-кеша LOD')

    expect(sceneNames(scene)).toEqual(['lod-chunk-0', 'lod-chunk-1'])
    expect(cache.getMetrics().activeChunkCount).toBe(2)
    expect(cache.getMetrics().cachedPointCount).toBe(4_000_000)
  })

  it('dispose удаляет geometry/material, но не общую texture; clear идемпотентен', () => {
    const { cache, scene, texture, created } = setup()
    cache.replaceActive([0, 1])
    cache.replaceActive([1])
    const geometrySpies = created.map((points) => vi.spyOn(points.geometry, 'dispose'))
    const materialSpies = created.map((points) =>
      vi.spyOn(points.material as THREE.PointsMaterial, 'dispose')
    )
    const textureDispose = vi.spyOn(texture, 'dispose')

    expect(cache.getMetrics().gpuChunkBytes).toBe(48)
    cache.clear()
    cache.clear()

    expect(scene.children).toHaveLength(0)
    expect(cache.getMetrics()).toEqual({
      cachedPointCount: 0,
      activePointCount: 0,
      activeChunkCount: 0,
      gpuChunkBytes: 0,
    })
    for (const spy of [...geometrySpies, ...materialSpies]) expect(spy).toHaveBeenCalledOnce()
    expect(textureDispose).not.toHaveBeenCalled()
  })
})
