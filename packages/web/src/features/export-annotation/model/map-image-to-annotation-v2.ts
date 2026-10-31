import type {
  AnnotationClassDefinition,
  AnnotationObject,
  AnnotationV2Document,
} from '@/entities/annotation'
import type { ImageAnnotation } from '@/entities/annotation/model/image-annotation'
import type { ClassDefinition } from '@/entities/annotation-class'

export interface MapImageToAnnotationV2Input {
  readonly objects: readonly ImageAnnotation[]
  readonly tags: readonly string[]
  readonly classes: readonly ClassDefinition[]
  readonly sceneId: string
  readonly fileName: string
  readonly width: number
  readonly height: number
  readonly sourceDocument?: AnnotationV2Document | undefined
  readonly annotator?: string | undefined
}

function isEditorManagedObject(object: AnnotationObject): boolean {
  return object.shape.type !== 'cuboid'
}

export function mapImageToAnnotationV2(input: MapImageToAnnotationV2Input): AnnotationV2Document {
  const { objects, tags, classes, sceneId, fileName, width, height, sourceDocument, annotator } =
    input
  const classById = new Map(classes.map((item) => [item.id, item]))
  const usedIds = new Set([...objects.map((object) => object.classId), ...tags])
  const editorClassDefinitions: AnnotationClassDefinition[] = classes
    .filter((item) => usedIds.has(item.id))
    .map((item) => ({ id: item.id, label: item.label, color: item.color }))
  const sourceObjects = sourceDocument?.objects ?? []
  const sourceObjectById = new Map(sourceObjects.map((object) => [object.id, object]))
  const mappedImageById = new Map<string, AnnotationObject>(
    objects.map((object) => {
      const sourceObject = sourceObjectById.get(object.id)
      if (sourceObject !== undefined && !isEditorManagedObject(sourceObject)) {
        throw new Error(
          `Невозможно сохранить аннотации: объект «${object.id}» имеет неподдерживаемый редактором тип`
        )
      }
      const mapped: AnnotationObject = {
        ...sourceObject,
        id: object.id,
        class: classById.has(object.classId) ? { id: object.classId } : { label: object.classId },
        shape: object.shape,
        ...(object.attributes !== undefined ? { attributes: object.attributes } : {}),
        ...(object.timestamps !== undefined ? { timestamps: object.timestamps } : {}),
      }
      return [object.id, mapped]
    })
  )

  const preservedObjects = sourceObjects.flatMap((object) => {
    const mapped = mappedImageById.get(object.id)
    if (mapped !== undefined) {
      return [mapped]
    }
    return isEditorManagedObject(object) ? [] : [object]
  })
  const newObjects = objects.flatMap((object) => {
    if (sourceObjectById.has(object.id)) {
      return []
    }
    const mapped = mappedImageById.get(object.id)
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
      sourceImage: {
        relativePath: fileName,
        width,
        height,
      },
    },
    classDefinitions,
    objects: [...preservedObjects, ...newObjects],
    tags: [...tags],
  }
}
