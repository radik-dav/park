import type { PointCloudLodNode } from '@/entities/point-cloud'
import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PointCloudLodChunkCache } from './lod-chunk-cache'
import { PointCloudLodController } from './point-cloud-lod-controller'

function makeNodes(): PointCloudLodNode[] {
  return [
    {
      center: [0, 0, 0],
      halfSize: 1,
      offset: 0,
      pointCount: 3,
      renderPointCount: 1,
      subtreePointCount: 3,
      children: [1, 2],
    },
    {
      center: [-0.5, 0, 0],
      halfSize: 0.5,
      offset: 1,
      pointCount: 1,
      renderPointCount: 1,
      subtreePointCount: 1,
      children: [],
    },
    {
      center: [0.5, 0, 0],
      halfSize: 0.5,
      offset: 2,
      pointCount: 1,
      renderPointCount: 1,
      subtreePointCount: 1,
      children: [],
    },
  ]
}

function setup() {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 1000)
  camera.position.set(0, 0, 2)
  camera.updateMatrixWorld()
  const texture = new THREE.Texture()
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3))
  const material = new THREE.PointsMaterial({ map: texture })
  const overview = new THREE.Points(geometry, material)
  overview.name = 'overview'
  scene.add(overview)
  const controller = new PointCloudLodController({
    scene,
    camera,
    nodes: makeNodes(),
    positions: new Float32Array([0, 0, 0, -0.5, 0, 10, 0.5, 0, 20]),
    overview,
    zRange: { min: 0, max: 20 },
    basePointSize: 0.1,
    texture,
  })
  return { scene, camera, texture, geometry, material, overview, controller }
}

function chunkNames(scene: THREE.Scene): string[] {
  return scene.children.map((child) => child.name).filter((name) => name.startsWith('lod-chunk-'))
}

beforeEach(() => {
  vi.useFakeTimers({ now: 0 })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('PointCloudLodController', () => {
  it('до первого overview-кадра только помечает dirty и не вызывает cache', () => {
    const replace = vi.spyOn(PointCloudLodChunkCache.prototype, 'replaceActive')
    const { controller, overview } = setup()

    controller.update(800, 0)

    expect(replace).not.toHaveBeenCalled()
    expect(overview.visible).toBe(true)
    controller.dispose()
  })

  it('после overview-кадра атомарно скрывает его только после успешного replaceActive', () => {
    const { controller, scene, overview } = setup()
    controller.notifyOverviewRendered()

    controller.update(800, 0)

    expect(chunkNames(scene)).toEqual(['lod-chunk-1', 'lod-chunk-2'])
    expect(overview.visible).toBe(false)
    controller.dispose()
  })

  it('coalesce изменения чаще 100 мс и trailing применяет последнюю камеру', () => {
    const replace = vi.spyOn(PointCloudLodChunkCache.prototype, 'replaceActive')
    const { controller, scene, camera } = setup()
    controller.notifyOverviewRendered()
    controller.update(800, 0)
    expect(replace).toHaveBeenCalledTimes(1)

    camera.position.z = 1
    controller.update(800, 50)
    camera.position.z = 300
    controller.update(800, 60)
    vi.advanceTimersByTime(49)
    expect(replace).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)

    expect(replace).toHaveBeenCalledTimes(2)
    expect(chunkNames(scene)).toEqual(['lod-chunk-0'])
    controller.update(800, 200)
    expect(replace).toHaveBeenCalledTimes(2)
    controller.dispose()
  })

  it('учитывает resize и сохраняет overview при ошибке replaceActive', () => {
    const { controller, scene, camera } = setup()
    camera.position.z = 10
    controller.notifyOverviewRendered()
    controller.update(50, 0)
    expect(chunkNames(scene)).toEqual(['lod-chunk-0'])

    controller.update(1000, 100)
    expect(chunkNames(scene)).toEqual(['lod-chunk-1', 'lod-chunk-2'])

    const failure = vi
      .spyOn(PointCloudLodChunkCache.prototype, 'replaceActive')
      .mockImplementation(() => {
        throw new Error('injected cache failure')
      })
    const failedController = setup()
    failedController.controller.notifyOverviewRendered()
    failedController.controller.update(800, 200)

    expect(failedController.overview.visible).toBe(true)
    expect(chunkNames(failedController.scene)).toEqual([])
    failure.mockRestore()
    controller.dispose()
    failedController.controller.dispose()
  })

  it('dispose отменяет trailing и один раз освобождает cache и overview resources', () => {
    const { controller, scene, texture, geometry, material, camera, overview } = setup()
    const clear = vi.spyOn(PointCloudLodChunkCache.prototype, 'clear')
    const geometryDispose = vi.spyOn(geometry, 'dispose')
    const materialDispose = vi.spyOn(material, 'dispose')
    const textureDispose = vi.spyOn(texture, 'dispose')
    controller.notifyOverviewRendered()
    controller.update(800, 0)
    camera.position.z = 300
    controller.update(800, 50)

    controller.dispose()
    controller.dispose()
    vi.advanceTimersByTime(1000)

    expect(clear).toHaveBeenCalledOnce()
    expect(geometryDispose).toHaveBeenCalledOnce()
    expect(materialDispose).toHaveBeenCalledOnce()
    expect(textureDispose).toHaveBeenCalledOnce()
    expect(scene.children).not.toContain(overview)
  })
})
