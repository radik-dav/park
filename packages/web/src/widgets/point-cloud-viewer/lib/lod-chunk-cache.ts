import type { PointCloudLodNode } from '@/entities/point-cloud'
import { POINT_CLOUD_LOD_CACHE_POINT_BUDGET } from '@shared/constants'
import * as THREE from 'three'

import type { ZRange } from './build-vertex-colors-from-z'
import { createLodChunk } from './create-lod-chunk'

export interface LodChunkCacheOptions {
  scene: THREE.Scene
  nodes: readonly PointCloudLodNode[]
  positions: Float32Array
  zRange: ZRange
  basePointSize: number
  texture: THREE.Texture
  cacheBudget?: number
  createChunk?: (node: PointCloudLodNode, nodeIndex: number) => THREE.Points
}

export interface LodChunkCacheMetrics {
  cachedPointCount: number
  activePointCount: number
  activeChunkCount: number
  gpuChunkBytes: number
}

interface LodChunkEntry {
  nodeIndex: number
  renderPointCount: number
  points: THREE.Points
  active: boolean
  pending: boolean
  lastUsed: number
}

export class PointCloudLodChunkCache {
  private readonly scene: THREE.Scene
  private readonly nodes: readonly PointCloudLodNode[]
  private readonly cacheBudget: number
  private readonly createChunk: (node: PointCloudLodNode, nodeIndex: number) => THREE.Points
  private readonly entries = new Map<number, LodChunkEntry>()
  private cachedPointCount = 0
  private clock = 0

  constructor(options: LodChunkCacheOptions) {
    this.scene = options.scene
    this.nodes = options.nodes
    this.cacheBudget = options.cacheBudget ?? POINT_CLOUD_LOD_CACHE_POINT_BUDGET
    this.createChunk =
      options.createChunk ??
      ((node, nodeIndex) =>
        createLodChunk({
          positions: options.positions,
          node,
          nodeIndex,
          zRange: options.zRange,
          basePointSize: options.basePointSize,
          texture: options.texture,
        }))
  }

  replaceActive(nodeIndices: readonly number[]): void {
    const targetIndices = [...new Set(nodeIndices)]
    const targetSet = new Set(targetIndices)
    const pendingEntries: LodChunkEntry[] = []
    const createdEntries: LodChunkEntry[] = []

    for (const nodeIndex of targetIndices) {
      const entry = this.entries.get(nodeIndex)
      if (entry === undefined) continue
      entry.pending = true
      entry.lastUsed = ++this.clock
      pendingEntries.push(entry)
    }

    try {
      for (const nodeIndex of targetIndices) {
        if (this.entries.has(nodeIndex)) continue
        const node = this.nodes[nodeIndex]
        if (node === undefined) throw new Error('Неизвестный узел LOD')
        this.ensureCapacity(node.renderPointCount)
        const points = this.createChunk(node, nodeIndex)
        const entry: LodChunkEntry = {
          nodeIndex,
          renderPointCount: node.renderPointCount,
          points,
          active: false,
          pending: true,
          lastUsed: ++this.clock,
        }
        this.entries.set(nodeIndex, entry)
        this.cachedPointCount += node.renderPointCount
        createdEntries.push(entry)
        pendingEntries.push(entry)
      }
    } catch (error) {
      for (const entry of createdEntries) {
        this.entries.delete(entry.nodeIndex)
        this.cachedPointCount -= entry.renderPointCount
        this.disposeEntry(entry)
      }
      for (const entry of pendingEntries) entry.pending = false
      throw error
    }

    for (const entry of this.entries.values()) {
      if (entry.active && !targetSet.has(entry.nodeIndex)) {
        entry.active = false
        this.scene.remove(entry.points)
      }
    }
    for (const nodeIndex of targetIndices) {
      const entry = this.entries.get(nodeIndex)
      if (entry === undefined) continue
      if (!entry.active) this.scene.add(entry.points)
      entry.active = true
      entry.pending = false
    }
  }

  getMetrics(): LodChunkCacheMetrics {
    let activePointCount = 0
    let activeChunkCount = 0
    let gpuChunkBytes = 0
    for (const entry of this.entries.values()) {
      if (entry.active) {
        activePointCount += entry.renderPointCount
        activeChunkCount += 1
      }
      const position = entry.points.geometry.getAttribute('position') as
        THREE.BufferAttribute | undefined
      const color = entry.points.geometry.getAttribute('color') as THREE.BufferAttribute | undefined
      gpuChunkBytes += (position?.array.byteLength ?? 0) + (color?.array.byteLength ?? 0)
    }
    return {
      cachedPointCount: this.cachedPointCount,
      activePointCount,
      activeChunkCount,
      gpuChunkBytes,
    }
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      this.scene.remove(entry.points)
      this.disposeEntry(entry)
    }
    this.entries.clear()
    this.cachedPointCount = 0
  }

  private ensureCapacity(incoming: number): void {
    while (this.cachedPointCount + incoming > this.cacheBudget) {
      const evictable = [...this.entries.values()]
        .filter((entry) => !entry.active && !entry.pending)
        .sort((a, b) => a.lastUsed - b.lastUsed || a.nodeIndex - b.nodeIndex)
      const oldest = evictable[0]
      if (oldest === undefined) throw new Error('Недостаточный бюджет GPU-кеша LOD')
      this.entries.delete(oldest.nodeIndex)
      this.cachedPointCount -= oldest.renderPointCount
      this.scene.remove(oldest.points)
      this.disposeEntry(oldest)
    }
  }

  private disposeEntry(entry: LodChunkEntry): void {
    entry.points.geometry.dispose()
    const materials = Array.isArray(entry.points.material)
      ? entry.points.material
      : [entry.points.material]
    for (const material of materials) material.dispose()
  }
}
