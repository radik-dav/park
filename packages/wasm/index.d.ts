export type PointCloudPoint = {
  x: number
  y: number
  z: number
}

export type PointCloudScene = {
  format: 'pcd' | 'ply' | 'las' | 'laz'
  points: PointCloudPoint[]
}

export function parse_point_cloud(fileName: string, bytes: Uint8Array): PointCloudScene
