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

/** Ссылка на класс по схеме v1: id из справочника либо свободный label. */
interface ClassRefValue {
  readonly id?: string
  readonly label?: string
}

interface AnnotationObjectValue {
  readonly id: string
  readonly class: ClassRefValue
  readonly shape: CuboidShapeValue
}

interface ClassDefinitionValue {
  readonly id: string
  readonly label: string
  readonly color?: string
}

export interface AnnotationDocumentForCuboids {
  readonly classDefinitions?: readonly ClassDefinitionValue[]
  readonly objects: readonly AnnotationObjectValue[]
}

/** Свободный label из документа: restore авто-регистрирует его в справочнике. */
export interface ClassLabelRef {
  readonly cuboidId: string
  readonly label: string
}

export interface MappedCuboidsFromV1 {
  /**
   * Кубоиды. Для ссылок `{id}` — classId как есть; для `{label}` classId равен
   * label (сырьё) и должен быть заменён на id после авто-регистрации (см. labelRefs).
   */
  readonly cuboids: readonly CuboidAnnotation[]
  readonly labelRefs: readonly ClassLabelRef[]
  /** Документный снимок классов — регистрируются в глобальном справочнике. */
  readonly definitions: readonly ClassDefinitionValue[]
}

export function mapAnnotationV1ToCuboids(
  document: AnnotationDocumentForCuboids
): MappedCuboidsFromV1 {
  const labelRefs: ClassLabelRef[] = []

  const cuboids = document.objects.map((object) => {
    const classRef = object.class
    let classId: string
    if (typeof classRef.id === 'string' && classRef.id !== '') {
      classId = classRef.id
    } else {
      // Старые документы: свободный label. Пустой label не должен попадать по схеме.
      classId = typeof classRef.label === 'string' ? classRef.label : ''
      labelRefs.push({ cuboidId: object.id, label: classId })
    }

    return {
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
    }
  })

  const definitions = (document.classDefinitions ?? []).map((definition) =>
    definition.color === undefined
      ? { id: definition.id, label: definition.label }
      : { id: definition.id, label: definition.label, color: definition.color }
  )

  return { cuboids, labelRefs, definitions }
}
