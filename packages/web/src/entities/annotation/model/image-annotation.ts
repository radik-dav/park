import type { AnnotationObject, AnnotationShape } from './types'

export type ImageAnnotationShape = Extract<
  AnnotationShape,
  { readonly type: 'rect' | 'polygon' | 'polyline' | 'point' }
>

export type ImageAnnotationTool = 'select' | 'rect' | 'polygon' | 'polyline' | 'point'

export interface ImageAnnotation {
  readonly id: string
  readonly classId: string
  readonly shape: ImageAnnotationShape
  readonly attributes?: AnnotationObject['attributes']
  readonly timestamps?: AnnotationObject['timestamps']
}

export interface ImageAnnotationSnapshot {
  readonly objects: readonly ImageAnnotation[]
  readonly tags: readonly string[]
}
