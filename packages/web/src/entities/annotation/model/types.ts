export interface AnnotationVec3 {
  readonly x: number
  readonly y: number
  readonly z: number
}

export interface AnnotationPoint2D {
  readonly x: number
  readonly y: number
}

export interface AnnotationExportMetadata {
  readonly exportedAt?: string
  readonly tool?: {
    readonly name?: string
    readonly version?: string
  }
  readonly annotator?: string
}

export type PointCloudSourceReference =
  | { readonly relativePath: string; readonly format?: string }
  | { readonly uri: string; readonly format?: string }
  | { readonly storageKey: string; readonly format?: string }

interface ImageDimensions {
  readonly width?: number
  readonly height?: number
}

export type ImageSourceReference =
  | ({ readonly relativePath: string } & ImageDimensions)
  | ({ readonly uri: string } & ImageDimensions)
  | ({ readonly storageKey: string } & ImageDimensions)

export interface AnnotationSceneMetadata {
  readonly lengthUnit?: 'm' | 'cm' | 'mm'
  readonly upAxis?: 'x' | 'y' | 'z' | '-x' | '-y' | '-z'
  readonly [key: string]: unknown
}

interface AnnotationSceneBase {
  readonly id: string
  readonly name?: string
  readonly metadata?: AnnotationSceneMetadata
}

export type AnnotationSceneV1 = AnnotationSceneBase & {
  readonly sourcePointCloud: PointCloudSourceReference
}

export type AnnotationSceneV2 = AnnotationSceneBase &
  (
    | {
        readonly sourcePointCloud: PointCloudSourceReference
        readonly sourceImage?: never
      }
    | {
        readonly sourceImage: ImageSourceReference
        readonly sourcePointCloud?: never
      }
  )

export interface AnnotationClassDefinition {
  readonly id: string
  readonly label: string
  readonly color?: string
}

export type AnnotationClassRef = { readonly id: string } | { readonly label: string }

export type AnnotationRotation =
  | {
      readonly type: 'euler-xyz-radians'
      readonly eulerXyz: AnnotationVec3
    }
  | {
      readonly type: 'euler-zyx-radians'
      readonly eulerZyx: AnnotationVec3
    }
  | {
      readonly type: 'quaternion-wxyz'
      readonly wxyz: {
        readonly w: number
        readonly x: number
        readonly y: number
        readonly z: number
      }
    }
  | {
      readonly type: 'yaw-pitch-roll-radians'
      readonly yawPitchRoll: AnnotationVec3
    }

export interface AnnotationCuboid {
  readonly center: AnnotationVec3
  readonly size: AnnotationVec3
  readonly rotation: AnnotationRotation
}

export interface CuboidAnnotationShape {
  readonly type: 'cuboid'
  readonly cuboid: AnnotationCuboid
}

export interface RectAnnotationShape {
  readonly type: 'rect'
  readonly rect: {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
  }
}

export interface PolygonAnnotationShape {
  readonly type: 'polygon'
  readonly polygon: {
    readonly points: readonly AnnotationPoint2D[]
  }
}

export interface PolylineAnnotationShape {
  readonly type: 'polyline'
  readonly polyline: {
    readonly points: readonly AnnotationPoint2D[]
  }
}

export interface PointAnnotationShape {
  readonly type: 'point'
  readonly point: AnnotationPoint2D
}

export type AnnotationShape =
  | CuboidAnnotationShape
  | RectAnnotationShape
  | PolygonAnnotationShape
  | PolylineAnnotationShape
  | PointAnnotationShape

export type AnnotationAttributeValue = string | number | boolean | null

export interface AnnotationObject<Shape extends AnnotationShape = AnnotationShape> {
  readonly id: string
  readonly class: AnnotationClassRef
  readonly attributes?: Readonly<Record<string, AnnotationAttributeValue>>
  readonly shape: Shape
  readonly timestamps?: {
    readonly createdAt?: string
    readonly updatedAt?: string
  }
}

export type AnnotationObjectV1 = AnnotationObject<CuboidAnnotationShape>

interface AnnotationDocumentBase {
  readonly $schema?: string
  readonly export?: AnnotationExportMetadata
  readonly classDefinitions?: readonly AnnotationClassDefinition[]
}

export type AnnotationV1Document = AnnotationDocumentBase & {
  readonly formatVersion: '1.0.0'
  readonly scene: AnnotationSceneV1
  readonly objects: readonly AnnotationObjectV1[]
}

export type AnnotationV2Document = AnnotationDocumentBase & {
  readonly formatVersion: '2.0.0'
  readonly scene: AnnotationSceneV2
  readonly objects: readonly AnnotationObject[]
  readonly tags?: readonly string[]
}

export type AnnotationDocument = AnnotationV1Document | AnnotationV2Document
