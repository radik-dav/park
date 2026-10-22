export type PointCloudScene = {
  format: 'pcd' | 'ply' | 'las' | 'laz'
  positions: Float32Array
  /** Обзорный LOD (ADR-023); пустой, если точек ≤ бюджета. */
  overviewPositions: Float32Array
}

export function parse_point_cloud(fileName: string, bytes: Uint8Array): PointCloudScene
