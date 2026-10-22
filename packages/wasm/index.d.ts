export type PointCloudScene = {
  format: 'pcd' | 'ply' | 'las' | 'laz'
  positions: Float32Array
}

export function parse_point_cloud(fileName: string, bytes: Uint8Array): PointCloudScene
