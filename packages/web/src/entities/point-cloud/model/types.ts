export interface PointCloudPoint {
  x: number
  y: number
  z: number
}

export type PointCloudFormat = 'pcd' | 'ply' | 'las' | 'laz'

export interface PointCloudScene {
  format: PointCloudFormat
  points: PointCloudPoint[]
}
