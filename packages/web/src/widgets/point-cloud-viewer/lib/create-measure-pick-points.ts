import type { PointCloudLodMode } from './build-lod-view'
import * as THREE from 'three'

export function createMeasurePickPoints(
  mode: PointCloudLodMode,
  positions: Float32Array
): THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null {
  if (mode !== 'legacy-overview') return null

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.computeBoundingSphere()
  const pickPoints = new THREE.Points(geometry, new THREE.PointsMaterial())
  pickPoints.name = 'measure-full-pick'
  pickPoints.visible = false
  return pickPoints
}
