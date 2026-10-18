import type { ClassDefinition } from '@/entities/annotation-class'

/**
 * slug справочника → KITTI type (issue #54).
 * Покрывает seed-набор #53; произвольные классы идут через label (см. resolveKittiType).
 */
export const KITTI_TYPE_BY_CLASS_ID: Record<string, string> = {
  car: 'Car',
  pedestrian: 'Pedestrian',
  cyclist: 'Cyclist',
  truck: 'Truck',
  van: 'Van',
  misc: 'Misc',
}

/**
 * KITTI-тип для classId: таблица → label из справочника → сырой id.
 * KITTI допускает произвольные строки type — информация не теряется.
 */
export function resolveKittiType(classId: string, classes: readonly ClassDefinition[]): string {
  const mapped = KITTI_TYPE_BY_CLASS_ID[classId]
  if (mapped !== undefined) {
    return mapped
  }
  return classes.find((item) => item.id === classId)?.label ?? classId
}
