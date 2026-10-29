import type {
  AnnotationClassDefinition,
  AnnotationObject,
  AnnotationV2Document,
} from '@/entities/annotation'
import type {
  ImageAnnotation,
  ImageAnnotationSnapshot,
} from '@/entities/annotation/model/image-annotation'

export interface ImageClassLabelRef {
  readonly objectId: string
  readonly label: string
}

export interface MappedImageAnnotationsFromV2 extends ImageAnnotationSnapshot {
  readonly labelRefs: readonly ImageClassLabelRef[]
  readonly definitions: readonly AnnotationClassDefinition[]
}

function mapObject(object: AnnotationObject): ImageAnnotation | null {
  if (object.shape.type === 'cuboid') {
    return null
  }
  const classId = 'id' in object.class ? object.class.id : object.class.label
  return {
    id: object.id,
    classId,
    shape: object.shape,
    ...(object.attributes !== undefined ? { attributes: object.attributes } : {}),
    ...(object.timestamps !== undefined ? { timestamps: object.timestamps } : {}),
  }
}

export function mapAnnotationV2ToImage(
  document: AnnotationV2Document
): MappedImageAnnotationsFromV2 {
  const labelRefs: ImageClassLabelRef[] = []
  const objects = document.objects.flatMap((object) => {
    const mapped = mapObject(object)
    if (mapped === null) {
      return []
    }
    if ('label' in object.class) {
      labelRefs.push({ objectId: object.id, label: object.class.label })
    }
    return [mapped]
  })

  return {
    objects,
    tags: [...(document.tags ?? [])],
    labelRefs,
    definitions: (document.classDefinitions ?? []).map((definition) =>
      definition.color === undefined
        ? { id: definition.id, label: definition.label }
        : { id: definition.id, label: definition.label, color: definition.color }
    ),
  }
}
