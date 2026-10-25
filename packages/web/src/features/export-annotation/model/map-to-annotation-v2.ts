import type { AnnotationClassDefinition, AnnotationV2Document } from '@/entities/annotation'
import type { ClassDefinition } from '@/entities/annotation-class'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import type { PointCloudFormat } from '@/entities/point-cloud'

export interface MapToAnnotationV2Input {
  readonly cuboids: readonly CuboidAnnotation[]
  readonly classes: readonly ClassDefinition[]
  readonly sceneId: string
  readonly fileName: string
  readonly format: PointCloudFormat
  /** Username текущего пользователя (из auth-стора на call-сайте). */
  readonly annotator?: string | undefined
}

/** Собирает exchange-документ v2 для записи, автосейва и нативного JSON-экспорта. */
export function mapToAnnotationV2(input: MapToAnnotationV2Input): AnnotationV2Document {
  const { cuboids, classes, sceneId, fileName, format, annotator } = input

  const classById = new Map(classes.map((item) => [item.id, item]))
  const usedIds = new Set(cuboids.map((cuboid) => cuboid.classId).filter((id) => classById.has(id)))
  const classDefinitions: AnnotationClassDefinition[] = classes
    .filter((item) => usedIds.has(item.id))
    .map((item) => ({ id: item.id, label: item.label, color: item.color }))

  return {
    formatVersion: '2.0.0',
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
