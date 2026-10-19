import type { ClassDefinition } from '@/entities/annotation-class'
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

/** Ссылка на класс по схеме v1: id из справочника, либо свободный label (fallback). */
type ClassRef = { readonly id: string } | { readonly label: string }

interface AnnotatedObject {
  readonly id: string
  readonly class: ClassRef
  readonly shape: {
    readonly type: 'cuboid'
    readonly cuboid: AnnotationCuboid
  }
}

interface ClassDefinitionValue {
  readonly id: string
  readonly label: string
  readonly color?: string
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
    /** Идентификатор аннотатора (issue #58); absent, если пользователь неизвестен. */
    readonly annotator?: string
  }
  readonly scene: AnnotationScene
  /** Снимок использованных классов — документ самодостаточен по схеме v1. */
  readonly classDefinitions: readonly ClassDefinitionValue[]
  readonly objects: readonly AnnotatedObject[]
}

export interface MapToAnnotationV1Input {
  readonly cuboids: readonly CuboidAnnotation[]
  readonly classes: readonly ClassDefinition[]
  readonly sceneId: string
  readonly fileName: string
  readonly format: PointCloudFormat
  /** Username текущего пользователя (из auth-стора на call-сайте). */
  readonly annotator?: string | undefined
}

export function mapToAnnotationV1(input: MapToAnnotationV1Input): AnnotationV1 {
  const { cuboids, classes, sceneId, fileName, format, annotator } = input

  const classById = new Map(classes.map((item) => [item.id, item]))
  const usedIds = new Set(cuboids.map((cuboid) => cuboid.classId).filter((id) => classById.has(id)))
  const classDefinitions: ClassDefinitionValue[] = classes
    .filter((item) => usedIds.has(item.id))
    .map((item) => ({ id: item.id, label: item.label, color: item.color }))

  return {
    formatVersion: '1.0.0',
    export: {
      exportedAt: new Date().toISOString(),
      tool: {
        name: 'point-cloud-app',
        version: '0.1.0',
      },
      ...(annotator !== undefined ? { annotator } : {}),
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
    classDefinitions,
    objects: cuboids.map((cuboid) => ({
      id: cuboid.id,
      // Известный справочнику класс — ссылка по id; иначе защитный fallback на label.
      class: classById.has(cuboid.classId) ? { id: cuboid.classId } : { label: cuboid.classId },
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
