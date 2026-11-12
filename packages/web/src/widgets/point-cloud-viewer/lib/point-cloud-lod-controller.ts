import type { PointCloudLodNode } from '@/entities/point-cloud'
import { publishPointCloudViewerMetrics } from '@/shared/perf/point-cloud-perf-debug'
import * as THREE from 'three'

import type { ZRange } from './build-vertex-colors-from-z'
import { PointCloudLodChunkCache } from './lod-chunk-cache'
import { selectLodNodes } from './select-lod-nodes'

const LOD_UPDATE_INTERVAL_MS = 100

export interface PointCloudLodControllerOptions {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  nodes: readonly PointCloudLodNode[]
  positions: Float32Array
  overview: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  zRange: ZRange
  basePointSize: number
  texture: THREE.Texture
  cacheBudget?: number
}

export class PointCloudLodController {
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly nodes: readonly PointCloudLodNode[]
  private readonly overview: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  private readonly cache: PointCloudLodChunkCache
  private hasRenderedOverviewFrame = false
  private dirty = true
  private lastAppliedAt = Number.NEGATIVE_INFINITY
  private trailingTimer: ReturnType<typeof setTimeout> | null = null
  private lastCameraMatrix: number[] | null = null
  private lastProjectionMatrix: number[] | null = null
  private lastViewportHeight: number | null = null
  private disposed = false

  constructor(options: PointCloudLodControllerOptions) {
    this.scene = options.scene
    this.camera = options.camera
    this.nodes = options.nodes
    this.overview = options.overview
    const cacheOptions = {
      scene: options.scene,
      nodes: options.nodes,
      positions: options.positions,
      zRange: options.zRange,
      basePointSize: options.basePointSize,
      texture: options.texture,
      ...(options.cacheBudget === undefined ? {} : { cacheBudget: options.cacheBudget }),
    }
    this.cache = new PointCloudLodChunkCache(cacheOptions)
  }

  update(viewportHeight: number, now = performance.now()): void {
    if (this.disposed) return
    this.camera.updateMatrixWorld()
    const cameraMatrix = Array.from(this.camera.matrixWorldInverse.elements)
    const projectionMatrix = Array.from(this.camera.projectionMatrix.elements)
    if (
      this.lastViewportHeight !== viewportHeight ||
      !sameElements(this.lastCameraMatrix, cameraMatrix) ||
      !sameElements(this.lastProjectionMatrix, projectionMatrix)
    ) {
      this.lastViewportHeight = viewportHeight
      this.lastCameraMatrix = cameraMatrix
      this.lastProjectionMatrix = projectionMatrix
      this.dirty = true
    }

    if (!this.hasRenderedOverviewFrame) {
      this.dirty = true
      return
    }
    if (!this.dirty) return
    const elapsed = now - this.lastAppliedAt
    if (elapsed >= LOD_UPDATE_INTERVAL_MS) {
      this.applySelection(now)
    } else {
      this.scheduleTrailing(LOD_UPDATE_INTERVAL_MS - elapsed)
    }
  }

  notifyOverviewRendered(): void {
    if (this.disposed || this.hasRenderedOverviewFrame) return
    this.hasRenderedOverviewFrame = true
    this.dirty = true
    publishPointCloudViewerMetrics({
      renderedPointCount: this.overview.geometry.getAttribute('position').count,
      visibleChunkCount: 1,
      gpuChunkBytes: 0,
    })
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.trailingTimer !== null) {
      clearTimeout(this.trailingTimer)
      this.trailingTimer = null
    }
    this.cache.clear()
    this.scene.remove(this.overview)
    this.overview.geometry.dispose()
    this.overview.material.dispose()
    this.overview.material.map?.dispose()
  }

  private scheduleTrailing(delay: number): void {
    if (this.trailingTimer !== null) return
    this.trailingTimer = setTimeout(() => {
      this.trailingTimer = null
      if (!this.disposed && this.dirty) this.applySelection(performance.now())
    }, delay)
  }

  private applySelection(now: number): void {
    if (this.trailingTimer !== null) {
      clearTimeout(this.trailingTimer)
      this.trailingTimer = null
    }
    this.camera.updateMatrixWorld()
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(
        this.camera.projectionMatrix,
        this.camera.matrixWorldInverse
      )
    )
    this.lastAppliedAt = now
    try {
      const selection = selectLodNodes({
        nodes: this.nodes,
        camera: this.camera,
        frustum,
        viewportHeight: this.lastViewportHeight ?? 0,
      })
      this.cache.replaceActive(selection.nodeIndices)
      this.overview.visible = false
      const metrics = this.cache.getMetrics()
      publishPointCloudViewerMetrics({
        renderedPointCount: metrics.activePointCount,
        visibleChunkCount: metrics.activeChunkCount,
        gpuChunkBytes: metrics.gpuChunkBytes,
      })
    } catch {
      // Cache replacement transactional: при ошибке остаётся прежний active/overview кадр.
    }
    this.dirty = false
  }
}

function sameElements(previous: readonly number[] | null, next: readonly number[]): boolean {
  return (
    previous !== null &&
    previous.length === next.length &&
    previous.every((value, index) => value === next[index])
  )
}
