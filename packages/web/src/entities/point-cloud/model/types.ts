export interface PointCloudPoint {
  x: number
  y: number
  z: number
}

export type PointCloudFormat = 'pcd' | 'ply'

export interface PointCloudScene {
  format: PointCloudFormat
  points: PointCloudPoint[]
}
