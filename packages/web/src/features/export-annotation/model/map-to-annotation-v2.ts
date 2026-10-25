import type {
  AnnotationClassDefinition,
  AnnotationObject,
  AnnotationV2Document,
} from '@/entities/annotation'
import type { ClassDefinition } from '@/entities/annotation-class'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import type { PointCloudFormat } from '@/entities/point-cloud'

export interface MapToAnnotationV2Input {
  readonly cuboids: readonly CuboidAnnotation[]
  readonly classes: readonly ClassDefinition[]
  readonly sceneId: string
  readonly fileName: string
  readonly format: PointCloudFormat
  /** Migrated source, из которого редактор восстановил текущие cuboids. */
  readonly sourceDocument?: AnnotationV2Document | undefined
  /** Username текущего пользователя (из auth-стора на call-сайте). */
  readonly annotator?: string | undefined
}

function isEditorManagedObject(object: AnnotationObject): boolean {
  return object.shape.type === 'cuboid' && object.shape.cuboid.rotation.type === 'euler-xyz-radians'
}

/** Собирает exchange-документ v2 для записи, автосейва и нативного JSON-экспорта. */
export function mapToAnnotationV2(input: MapToAnnotationV2Input): AnnotationV2Document {
  const { cuboids, classes, sceneId, fileName, format, sourceDocument, annotator } = input

  const classById = new Map(classes.map((item) => [item.id, item]))
  const usedIds = new Set(cuboids.map((cuboid) => cuboid.classId).filter((id) => classById.has(id)))
  const editorClassDefinitions: AnnotationClassDefinition[] = classes
    .filter((item) => usedIds.has(item.id))
    .map((item) => ({ id: item.id, label: item.label, color: item.color }))
  const sourceObjects = sourceDocument?.objects ?? []
  const sourceObjectById = new Map(sourceObjects.map((object) => [object.id, object]))
  const mappedCuboidById = new Map<string, AnnotationObject>(
    cuboids.map((cuboid) => {
      const sourceObject = sourceObjectById.get(cuboid.id)
      if (sourceObject !== undefined && !isEditorManagedObject(sourceObject)) {
        throw new Error(
          `Невозможно сохранить аннотации: объект «${cuboid.id}» имеет неподдерживаемый редактором тип`
        )
      }

      const mapped: AnnotationObject = {
        ...sourceObject,
        id: cuboid.id,
        // Известный справочнику класс — ссылка по id; иначе защитный fallback на label.
        class: classById.has(cuboid.classId) ? { id: cuboid.classId } : { label: cuboid.classId },
        shape: {
          type: 'cuboid',
          cuboid: {
            center: { x: cuboid.position[0], y: cuboid.position[1], z: cuboid.position[2] },
            size: { x: cuboid.scale[0], y: cuboid.scale[1], z: cuboid.scale[2] },
            rotation: {
              type: 'euler-xyz-radians',
              eulerXyz: { x: cuboid.rotation[0], y: cuboid.rotation[1], z: cuboid.rotation[2] },
            },
          },
        },
      }
      return [cuboid.id, mapped]
    })
  )

  const preservedObjects = sourceObjects.flatMap((object) => {
    const mapped = mappedCuboidById.get(object.id)
    if (mapped !== undefined) {
      return [mapped]
    }
    // Отсутствие editor-managed cuboid в store означает его явное удаление.
    return isEditorManagedObject(object) ? [] : [object]
  })
  const newObjects = cuboids.flatMap((cuboid) => {
    if (sourceObjectById.has(cuboid.id)) {
      return []
    }
    const mapped = mappedCuboidById.get(cuboid.id)
    return mapped === undefined ? [] : [mapped]
  })
  const sourceDefinitionIds = new Set(
    (sourceDocument?.classDefinitions ?? []).map((definition) => definition.id)
  )
  const classDefinitions = [
    ...(sourceDocument?.classDefinitions ?? []).map((sourceDefinition) => {
      const editorDefinition = classById.get(sourceDefinition.id)
      return editorDefinition === undefined
        ? sourceDefinition
        : {
            id: editorDefinition.id,
            label: editorDefinition.label,
            color: editorDefinition.color,
          }
    }),
    ...editorClassDefinitions.filter((definition) => !sourceDefinitionIds.has(definition.id)),
  ]

  return {
    ...sourceDocument,
    formatVersion: '2.0.0',
    export: {
      ...sourceDocument?.export,
      exportedAt: new Date().toISOString(),
      tool: {
        name: 'point-cloud-app',
        version: '0.1.0',
      },
      ...(annotator !== undefined ? { annotator } : {}),
    },
    scene: sourceDocument?.scene ?? {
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
    objects: [...preservedObjects, ...newObjects],
  }
}
