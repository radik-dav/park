import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import type { PointCloudFormat } from '@/entities/point-cloud'

interface Vec3 {
  readonly x: number
  readonly y: number
  readonly z: number
}

interface AnnotationCuboid {
  readonly center: Vec3
  readonly size: Vec3
  readonly rotation: {
    readonly type: 'euler-xyz-radians'
    readonly eulerXyz: Vec3
  }
}

interface AnnotatedObject {
  readonly id: string
  readonly class: { readonly label: string }
  readonly shape: {
    readonly type: 'cuboid'
    readonly cuboid: AnnotationCuboid
  }
}

interface AnnotationScene {
  readonly id: string
  readonly name: string
  readonly sourcePointCloud: {
    readonly relativePath: string
    readonly format: PointCloudFormat
  }
  readonly metadata: {
    readonly lengthUnit: string
    readonly upAxis: string
  }
}

export interface AnnotationV1 {
  readonly formatVersion: '1.0.0'
  readonly export: {
    readonly exportedAt: string
    readonly tool: {
      readonly name: string
      readonly version: string
    }
  }
  readonly scene: AnnotationScene
  readonly objects: readonly AnnotatedObject[]
}

export interface MapToAnnotationV1Input {
  readonly cuboids: readonly CuboidAnnotation[]
  readonly sceneId: string
  readonly fileName: string
  readonly format: PointCloudFormat
}

export function mapToAnnotationV1(input: MapToAnnotationV1Input): AnnotationV1 {
  const { cuboids, sceneId, fileName, format } = input

  return {
    formatVersion: '1.0.0',
    export: {
      exportedAt: new Date().toISOString(),
      tool: {
        name: 'point-cloud-app',
        version: '0.1.0',
      },
    },
    scene: {
      id: sceneId,
      name: fileName,
      sourcePointCloud: {
        relativePath: fileName,
        format,
      },
      metadata: {
        lengthUnit: 'm',
        upAxis: 'z',
      },
    },
    objects: cuboids.map((cuboid) => ({
      id: cuboid.id,
      class: { label: cuboid.className },
      shape: {
        type: 'cuboid' as const,
        cuboid: {
          center: { x: cuboid.position[0], y: cuboid.position[1], z: cuboid.position[2] },
          size: { x: cuboid.scale[0], y: cuboid.scale[1], z: cuboid.scale[2] },
          rotation: {
            type: 'euler-xyz-radians' as const,
            eulerXyz: { x: cuboid.rotation[0], y: cuboid.rotation[1], z: cuboid.rotation[2] },
          },
        },
      },
    })),
  }
}
