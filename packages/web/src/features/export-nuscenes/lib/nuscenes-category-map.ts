import type { ClassDefinition } from '@/entities/annotation-class'

/**
 * slug справочника → nuScenes category (issue #55).
 * Покрывает seed-набор #53; прочие классы идут label/id как кастомная категория
 * (devkit допускает расширение таксономии).
 */
export const NUSCENES_CATEGORY_BY_CLASS_ID: Record<string, string> = {
  car: 'vehicle.car',
  // nuScenes vehicle.car включает van/minivan/SUV по таксономии датасета.
  van: 'vehicle.car',
  truck: 'vehicle.truck',
  pedestrian: 'human.pedestrian.adult',
  // Detection-конвенция nuScenes: bicycle — велосипед с райдером.
  cyclist: 'vehicle.bicycle',
  misc: 'movable_object.debris',
}

/** nuScenes-категория для classId: таблица → label из справочника → сырой id. */
export function resolveNuscenesCategory(
  classId: string,
  classes: readonly ClassDefinition[]
): string {
  const mapped = NUSCENES_CATEGORY_BY_CLASS_ID[classId]
  if (mapped !== undefined) {
    return mapped
  }
  return classes.find((item) => item.id === classId)?.label ?? classId
}
