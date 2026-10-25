import type { PointCloudScene } from '@/entities/point-cloud'

export type SceneKind = 'point_cloud' | 'image'

export type PointCloudSceneData = PointCloudScene & {
  readonly kind: 'point_cloud'
}

export interface ImageSceneData {
  readonly kind: 'image'
  readonly image: ImageBitmap | HTMLImageElement
  readonly width: number
  readonly height: number
}

export type SceneData = PointCloudSceneData | ImageSceneData
