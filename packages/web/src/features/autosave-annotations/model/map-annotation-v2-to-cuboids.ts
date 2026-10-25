import type { AnnotationClassDefinition, AnnotationObject } from '@/entities/annotation'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'

export interface AnnotationDocumentForCuboids {
  readonly classDefinitions?: readonly AnnotationClassDefinition[]
  readonly objects: readonly AnnotationObject[]
}

/** Свободный label из документа: restore авто-регистрирует его в справочнике. */
export interface ClassLabelRef {
  readonly cuboidId: string
  readonly label: string
}

export interface MappedCuboidsFromV2 {
  /**
   * Кубоиды. Для ссылок `{id}` — classId как есть; для `{label}` classId равен
   * label (сырьё) и должен быть заменён на id после авто-регистрации (см. labelRefs).
   */
  readonly cuboids: readonly CuboidAnnotation[]
  readonly labelRefs: readonly ClassLabelRef[]
  /** Документный снимок классов — регистрируются в глобальном справочнике. */
  readonly definitions: readonly AnnotationClassDefinition[]
}

export function mapAnnotationV2ToCuboids(
  document: AnnotationDocumentForCuboids
): MappedCuboidsFromV2 {
  const labelRefs: ClassLabelRef[] = []

  const cuboids = document.objects.flatMap((object) => {
    // Point-cloud editor восстанавливает только поддерживаемые им cuboid-объекты.
    if (
      object.shape.type !== 'cuboid' ||
      object.shape.cuboid.rotation.type !== 'euler-xyz-radians'
    ) {
      return []
    }

    const classRef = object.class
    let classId: string
    if ('id' in classRef && classRef.id !== '') {
      classId = classRef.id
    } else {
      // Пустой label не должен попадать по схеме; fallback сохраняет старое поведение.
      classId = 'label' in classRef ? classRef.label : ''
      labelRefs.push({ cuboidId: object.id, label: classId })
    }

    return [
      {
        id: object.id,
        classId,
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
      },
    ]
  })

  const definitions = (document.classDefinitions ?? []).map((definition) =>
    definition.color === undefined
      ? { id: definition.id, label: definition.label }
      : { id: definition.id, label: definition.label, color: definition.color }
  )

  return { cuboids, labelRefs, definitions }
}
