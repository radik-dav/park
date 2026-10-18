import type { ClassDefinition } from '@/entities/annotation-class'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import type { PointCloudFormat } from '@/entities/point-cloud'

import { resolveNuscenesCategory } from './nuscenes-category-map'
import { nuscenesToken } from './nuscenes-tokens'

export interface MapToNuscenesInput {
  readonly cuboids: readonly CuboidAnnotation[]
  readonly classes: readonly ClassDefinition[]
  /** Стабильный ключ сцены (relativePath / sceneKey) — источник токенов. */
  readonly sceneKey: string
  readonly fileName: string
  readonly format: PointCloudFormat
}

interface NuscenesSampleAnnotation {
  token: string
  sample_token: string
  instance_token: string
  visibility_token: string
  attribute_tokens: string[]
  translation: [number, number, number]
  /** [width, length, height] — порядок nuScenes. */
  size: [number, number, number]
  /** Кватернион [w, x, y, z] из yaw вокруг z-up. */
  rotation: [number, number, number, number]
  prev: string
  next: string
  num_lidar_pts: number
  num_radar_pts: number
}

/** Стандартная таблица visibility nuScenes (токены "1"–"4"). */
const VISIBILITY_TABLE = [
  { token: '1', level: '0-40%', description: 'Часть объекта видна (0-40%)' },
  { token: '2', level: '40-60%', description: 'Видно 40-60% объекта' },
  { token: '3', level: '60-80%', description: 'Видно 60-80% объекта' },
  { token: '4', level: '80-100%', description: 'Объект виден почти полностью (80-100%)' },
]

/**
 * Конверсия cuboid-аннотаций в таблицы nuScenes (issue #55, ADR-017).
 * Global z-up фрейм совпадает с нашим миром: translation — центр бокса как есть,
 * кватернион из yaw без инверсии знака. Одна сцена = один sample.
 * Возвращает 13 таблиц devkit-папки (имя → строки).
 */
export function mapCuboidsToNuscenesTables(input: MapToNuscenesInput): Record<string, unknown[]> {
  const { cuboids, classes, sceneKey, fileName, format } = input

  const logToken = nuscenesToken(`pca-nuscenes:log:${sceneKey}`)
  const sceneToken = nuscenesToken(`pca-nuscenes:scene:${sceneKey}`)
  const sampleToken = nuscenesToken(`pca-nuscenes:sample:${sceneKey}`)
  const egoPoseToken = nuscenesToken(`pca-nuscenes:ego-pose:${sceneKey}`)
  const sensorToken = nuscenesToken('pca-nuscenes:sensor:lidar-top')
  const calibratedSensorToken = nuscenesToken(`pca-nuscenes:calibrated-sensor:${sceneKey}`)
  const sampleDataToken = nuscenesToken(`pca-nuscenes:sample-data:${sceneKey}`)

  const categoryTokenByName = new Map<string, string>()
  const categoryName = (classId: string): string => {
    const name = resolveNuscenesCategory(classId, classes)
    if (!categoryTokenByName.has(name)) {
      categoryTokenByName.set(name, nuscenesToken(`pca-nuscenes:category:${name}`))
    }
    return name
  }

  const instances = cuboids.map((cuboid) => {
    const name = categoryName(cuboid.classId)
    return {
      token: nuscenesToken(`pca-nuscenes:instance:${cuboid.id}`),
      category_token: categoryTokenByName.get(name) ?? '',
      nbr_annotations: 1,
      first_annotation_token: nuscenesToken(`pca-nuscenes:annotation:${cuboid.id}`),
      last_annotation_token: nuscenesToken(`pca-nuscenes:annotation:${cuboid.id}`),
    }
  })

  const sampleAnnotations: NuscenesSampleAnnotation[] = cuboids.map((cuboid) => ({
    token: nuscenesToken(`pca-nuscenes:annotation:${cuboid.id}`),
    sample_token: sampleToken,
    instance_token: nuscenesToken(`pca-nuscenes:instance:${cuboid.id}`),
    visibility_token: '1',
    attribute_tokens: [],
    translation: [cuboid.position[0], cuboid.position[1], cuboid.position[2]],
    size: [cuboid.scale[1], cuboid.scale[0], cuboid.scale[2]],
    rotation: yawToQuaternion(cuboid.rotation[2]),
    prev: '',
    next: '',
    num_lidar_pts: 0,
    num_radar_pts: 0,
  }))

  const categories = [...categoryTokenByName.entries()].map(([name, token]) => ({
    token,
    name,
    description: '',
  }))

  return {
    'scene.json': [
      {
        token: sceneToken,
        log_token: logToken,
        nbr_samples: 1,
        first_sample_token: sampleToken,
        last_sample_token: sampleToken,
        name: sceneKey,
        description: `Экспортировано из point-cloud-app: ${fileName}`,
      },
    ],
    'log.json': [
      {
        token: logToken,
        logfile: '',
        vehicle: 'point-cloud-app',
        date_captured: '',
        location: '',
      },
    ],
    'sample.json': [
      { token: sampleToken, timestamp: 0, scene_token: sceneToken, prev: '', next: '' },
    ],
    'sample_data.json': [
      {
        token: sampleDataToken,
        sample_token: sampleToken,
        ego_pose_token: egoPoseToken,
        calibrated_sensor_token: calibratedSensorToken,
        filename: sceneKey,
        fileformat: format,
        width: 0,
        height: 0,
        timestamp: 0,
        is_key_frame: true,
        prev: '',
        next: '',
      },
    ],
    'ego_pose.json': [
      { token: egoPoseToken, translation: [0, 0, 0], rotation: [1, 0, 0, 0], timestamp: 0 },
    ],
    'calibrated_sensor.json': [
      {
        token: calibratedSensorToken,
        sensor_token: sensorToken,
        translation: [0, 0, 0],
        rotation: [1, 0, 0, 0],
        camera_intrinsic: [],
      },
    ],
    'sensor.json': [{ token: sensorToken, channel: 'LIDAR_TOP', modality: 'lidar' }],
    'category.json': categories,
    'instance.json': instances,
    'sample_annotation.json': sampleAnnotations,
    'attribute.json': [],
    'map.json': [],
    'visibility.json': VISIBILITY_TABLE,
  }
}

/** yaw (рад, вокруг z-up) → кватернион [w, x, y, z]; оба фрейма правые — знак не инвертируется. */
export function yawToQuaternion(yaw: number): [number, number, number, number] {
  const half = yaw / 2
  return [Math.cos(half), 0, 0, Math.sin(half)]
}
