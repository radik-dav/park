import type { PointCloudLodNode } from '@/entities/point-cloud'
import * as THREE from 'three'

export interface NearestPointHit {
  point: THREE.Vector3
  sourcePoint: THREE.Vector3
  sourceIndex: number
  distance: number
  distanceToRay: number
}

interface NodeCandidate {
  nodeIndex: number
  distance: number
}

function compareCandidates(a: NodeCandidate, b: NodeCandidate): number {
  return a.distance - b.distance || b.nodeIndex - a.nodeIndex
}

function intersectNodeBox(
  node: PointCloudLodNode,
  ray: THREE.Ray,
  threshold: number
): THREE.Vector3 | null {
  const [x, y, z] = node.center
  const extent = node.halfSize + threshold
  const box = new THREE.Box3(
    new THREE.Vector3(x - extent, y - extent, z - extent),
    new THREE.Vector3(x + extent, y + extent, z + extent)
  )
  const intersection = ray.intersectBox(box, new THREE.Vector3())
  if (intersection !== null && box.containsPoint(ray.origin)) intersection.copy(ray.origin)
  return intersection
}

export function nearestPointOnRay(options: {
  nodes: readonly PointCloudLodNode[]
  positions: Float32Array
  ray: THREE.Ray
  threshold: number
  near: number
  far: number
}): NearestPointHit | null {
  const { nodes, positions, ray, threshold, near, far } = options
  const root = nodes[0]
  if (root === undefined) return null
  const rootIntersection = intersectNodeBox(root, ray, threshold)
  if (rootIntersection === null) return null

  const candidates: NodeCandidate[] = [
    { nodeIndex: 0, distance: ray.origin.distanceTo(rootIntersection) },
  ]
  const thresholdSquared = threshold * threshold
  let best: NearestPointHit | null = null

  while (candidates.length > 0) {
    candidates.sort(compareCandidates)
    const candidate = candidates.pop()
    if (candidate === undefined) break
    if (best !== null && candidate.distance > best.distance) break
    const node = nodes[candidate.nodeIndex]
    if (node === undefined) continue

    const end = Math.min(node.offset + node.pointCount, Math.floor(positions.length / 3))
    for (let sourceIndex = node.offset; sourceIndex < end; sourceIndex++) {
      const sourcePoint = new THREE.Vector3().fromArray(positions, sourceIndex * 3)
      const distanceSq = ray.distanceSqToPoint(sourcePoint)
      if (!(distanceSq < thresholdSquared)) continue
      const projected = ray.closestPointToPoint(sourcePoint, new THREE.Vector3())
      const distance = ray.origin.distanceTo(projected)
      if (distance < near || distance > far) continue
      if (
        best !== null &&
        (distance > best.distance || (distance === best.distance && sourceIndex > best.sourceIndex))
      ) {
        continue
      }
      best = {
        point: projected,
        sourcePoint,
        sourceIndex,
        distance,
        distanceToRay: Math.sqrt(distanceSq),
      }
    }

    for (const childIndex of node.children) {
      const child = nodes[childIndex]
      if (child === undefined) continue
      const intersection = intersectNodeBox(child, ray, threshold)
      if (intersection === null) continue
      const distance = ray.origin.distanceTo(intersection)
      if (best !== null && distance > best.distance) continue
      candidates.push({ nodeIndex: childIndex, distance })
    }
  }

  return best
}
