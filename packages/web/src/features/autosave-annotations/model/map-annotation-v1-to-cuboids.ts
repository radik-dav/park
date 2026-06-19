import type { CuboidAnnotation } from '@/entities/cuboid-annotation'

interface Vec3Value {
  readonly x: number
  readonly y: number
  readonly z: number
}

interface CuboidShapeValue {
  readonly type: 'cuboid'
  readonly cuboid: {
    readonly center: Vec3Value
    readonly rotation: {
      readonly type: 'euler-xyz-radians'
      readonly eulerXyz: Vec3Value
    }
    readonly size: Vec3Value
  }
}

interface AnnotationObjectValue {
  readonly id: string
  readonly class: {
    readonly label: string
  }
  readonly shape: CuboidShapeValue
}

export interface AnnotationDocumentForCuboids {
  readonly objects: readonly AnnotationObjectValue[]
}

export function mapAnnotationV1ToCuboids(
  document: AnnotationDocumentForCuboids
): readonly CuboidAnnotation[] {
  return document.objects.map((object) => ({
    id: object.id,
    className: object.class.label,
    position: [
      object.shape.cuboid.center.x,
      object.shape.cuboid.center.y,
      object.shape.cuboid.center.z,
    ] as const,
    rotation: [
      object.shape.cuboid.rotation.eulerXyz.x,
      object.shape.cuboid.rotation.eulerXyz.y,
      object.shape.cuboid.rotation.eulerXyz.z,
    ] as const,
    scale: [
      object.shape.cuboid.size.x,
      object.shape.cuboid.size.y,
      object.shape.cuboid.size.z,
    ] as const,
  }))
}
