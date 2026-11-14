import type { PointCloudLodNode } from '@/entities/point-cloud'
import * as THREE from 'three'

import type { PointCloudLodMode } from './build-lod-view'
import { nearestPointOnRay, type NearestPointHit } from './nearest-point-on-ray'

export interface ResolveMeasureHitOptions {
  mode: PointCloudLodMode
  raycaster: THREE.Raycaster
  pickPoints: THREE.Points
  nodes: readonly PointCloudLodNode[]
  positions: Float32Array
}

export function resolveMeasureHit(
  options: ResolveMeasureHitOptions
): NearestPointHit | THREE.Intersection | null {
  const { mode, raycaster, pickPoints, nodes, positions } = options
  if (mode === 'progressive') {
    return nearestPointOnRay({
      nodes,
      positions,
      ray: raycaster.ray,
      threshold: raycaster.params.Points.threshold,
      near: raycaster.near,
      far: raycaster.far,
    })
  }
  return raycaster.intersectObject(pickPoints, false)[0] ?? null
}

export function projectedMeasurePoint(
  hit: NearestPointHit | THREE.Intersection | null
): [number, number, number] | null {
  if (hit === null) return null
  return [hit.point.x, hit.point.y, hit.point.z]
}
