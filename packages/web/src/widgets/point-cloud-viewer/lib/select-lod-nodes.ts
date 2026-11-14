import type { PointCloudLodNode } from '@/entities/point-cloud'
import { POINT_CLOUD_RENDER_POINT_BUDGET } from '@shared/constants'
import * as THREE from 'three'

export const LOD_SCREEN_ERROR_PX = 16

export interface LodSelection {
  nodeIndices: number[]
  renderPointCount: number
}

export function projectLodNodeSizePx(
  node: PointCloudLodNode,
  camera: THREE.PerspectiveCamera,
  viewportHeight: number
): number {
  const center = new THREE.Vector3(...node.center).applyMatrix4(camera.matrixWorldInverse)
  const centerDepth = -center.z
  const depth = Math.max(centerDepth - node.halfSize, camera.near, 1e-6)
  return (
    (2 * node.halfSize * viewportHeight) /
    (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * depth)
  )
}

interface Candidate {
  nodeIndex: number
  sizePx: number
}

function compareCandidates(a: Candidate, b: Candidate): number {
  return a.sizePx - b.sizePx || b.nodeIndex - a.nodeIndex
}

function nodeBox(node: PointCloudLodNode): THREE.Box3 {
  const [x, y, z] = node.center
  const extent = node.halfSize
  return new THREE.Box3(
    new THREE.Vector3(x - extent, y - extent, z - extent),
    new THREE.Vector3(x + extent, y + extent, z + extent)
  )
}

export function selectLodNodes(options: {
  nodes: readonly PointCloudLodNode[]
  camera: THREE.PerspectiveCamera
  frustum: THREE.Frustum
  viewportHeight: number
  budget?: number
}): LodSelection {
  const {
    nodes,
    camera,
    frustum,
    viewportHeight,
    budget = POINT_CLOUD_RENDER_POINT_BUDGET,
  } = options
  const root = nodes[0]
  if (
    root === undefined ||
    root.renderPointCount > budget ||
    !frustum.intersectsBox(nodeBox(root))
  ) {
    return { nodeIndices: [], renderPointCount: 0 }
  }

  const selected = new Set<number>([0])
  const candidates: Candidate[] = [
    { nodeIndex: 0, sizePx: projectLodNodeSizePx(root, camera, viewportHeight) },
  ]
  let deferred: Candidate[] = []
  let renderPointCount = root.renderPointCount

  while (candidates.length > 0) {
    candidates.sort(compareCandidates)
    const candidate = candidates.pop()
    if (candidate === undefined) break
    const node = nodes[candidate.nodeIndex]
    if (node === undefined || candidate.sizePx <= LOD_SCREEN_ERROR_PX) continue

    const visibleChildren = node.children.filter((childIndex) => {
      const child = nodes[childIndex]
      return child !== undefined && frustum.intersectsBox(nodeBox(child))
    })
    if (visibleChildren.length === 0) continue

    let childrenRenderPointCount = 0
    for (const childIndex of visibleChildren) {
      const child = nodes[childIndex]
      if (child !== undefined) childrenRenderPointCount += child.renderPointCount
    }
    const nextRenderPointCount = renderPointCount - node.renderPointCount + childrenRenderPointCount
    if (nextRenderPointCount > budget) {
      deferred.push(candidate)
      continue
    }

    selected.delete(candidate.nodeIndex)
    renderPointCount = nextRenderPointCount
    for (const childIndex of visibleChildren) {
      const child = nodes[childIndex]
      if (child === undefined) continue
      selected.add(childIndex)
      candidates.push({
        nodeIndex: childIndex,
        sizePx: projectLodNodeSizePx(child, camera, viewportHeight),
      })
    }

    if (deferred.length > 0) {
      candidates.push(...deferred)
      deferred = []
    }
  }

  return {
    nodeIndices: [...selected].sort((a, b) => a - b),
    renderPointCount,
  }
}
