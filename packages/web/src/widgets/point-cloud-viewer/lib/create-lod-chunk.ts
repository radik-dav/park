import type { PointCloudLodNode } from '@/entities/point-cloud'
import * as THREE from 'three'

import { buildVertexColorsFromPositions, type ZRange } from './build-vertex-colors-from-z'

export interface CreateLodChunkOptions {
  positions: Float32Array
  node: PointCloudLodNode
  nodeIndex: number
  zRange: ZRange
  basePointSize: number
  texture: THREE.Texture
}

export function createLodChunk(options: CreateLodChunkOptions): THREE.Points {
  const { positions, node, nodeIndex, zRange, basePointSize, texture } = options
  const renderPositions = positions.subarray(
    node.offset * 3,
    (node.offset + node.renderPointCount) * 3
  )
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(renderPositions, 3))
  const colors = buildVertexColorsFromPositions(renderPositions, zRange)
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  const material = new THREE.PointsMaterial({
    size: basePointSize * Math.cbrt(node.subtreePointCount / node.renderPointCount),
    vertexColors: true,
    sizeAttenuation: true,
    map: texture,
    alphaTest: 0.5,
    depthWrite: false,
    transparent: true,
    opacity: 1,
  })
  const points = new THREE.Points(geometry, material)
  points.name = `lod-chunk-${String(nodeIndex)}`
  points.userData['lodNodeIndex'] = nodeIndex
  return points
}
