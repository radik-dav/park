export type PointCloudLodNode = {
  center: [number, number, number]
  halfSize: number
  offset: number
  pointCount: number
  renderPointCount: number
  subtreePointCount: number
  children: number[]
}

export type PointCloudScene = {
  format: 'pcd' | 'ply' | 'las' | 'laz'
  positions: Float32Array
  /** Обзорный LOD (ADR-023); пустой, если точек ≤ бюджета. */
  overviewPositions: Float32Array
  lodNodes?: PointCloudLodNode[]
}

export function parse_point_cloud(fileName: string, bytes: Uint8Array): PointCloudScene
