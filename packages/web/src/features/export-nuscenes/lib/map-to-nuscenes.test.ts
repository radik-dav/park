import { describe, expect, it } from 'vitest'

import type { ClassDefinition } from '@/entities/annotation-class'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'

import { mapCuboidsToNuscenesTables, yawToQuaternion } from './map-to-nuscenes'
import { nuscenesToken } from './nuscenes-tokens'

const CLASSES: ClassDefinition[] = [{ id: 'tram', label: 'Трамвай', color: '#aa00ff' }]

function cuboid(partial: Partial<CuboidAnnotation> = {}): CuboidAnnotation {
  return {
    id: 'cuboid-1',
    classId: 'car',
    position: [1, 2, 3],
    rotation: [0, 0, 0],
    scale: [4, 2, 1.5],
    ...partial,
  }
}

function baseInput(cuboids: readonly CuboidAnnotation[]) {
  return {
    cuboids,
    classes: CLASSES,
    sceneKey: 'scenes/demo.pcd',
    fileName: 'demo.pcd',
    format: 'pcd' as const,
  }
}

interface AnnotationRow {
  instance_token: string
  translation: number[]
  size: number[]
  rotation: number[]
}

interface InstanceRow {
  token: string
  category_token: string
  first_annotation_token: string
}

describe('mapCuboidsToNuscenesTables', () => {
  it('содержит все 13 таблиц devkit-папки', () => {
    const tables = mapCuboidsToNuscenesTables(baseInput([cuboid()]))
    expect(Object.keys(tables).sort()).toEqual(
      [
        'attribute.json',
        'calibrated_sensor.json',
        'category.json',
        'ego_pose.json',
        'instance.json',
        'log.json',
        'map.json',
        'sample.json',
        'sample_annotation.json',
        'sample_data.json',
        'scene.json',
        'sensor.json',
        'visibility.json',
      ].sort()
    )
  })

  it('метаданные экспорта используют имя ПАРК', () => {
    const tables = mapCuboidsToNuscenesTables(baseInput([cuboid()]))
    const scene = tables['scene.json']?.[0] as { description: string }
    const log = tables['log.json']?.[0] as { vehicle: string }

    expect(scene.description).toBe('Экспортировано из ПАРК: demo.pcd')
    expect(log.vehicle).toBe('park')
  })

  it('annotation: translation — центр как есть, size [w,l,h], instance связан токеном', () => {
    const tables = mapCuboidsToNuscenesTables(baseInput([cuboid()]))
    const annotation = tables['sample_annotation.json']?.[0] as AnnotationRow
    const instance = tables['instance.json']?.[0] as InstanceRow

    expect(annotation.translation).toEqual([1, 2, 3])
    expect(annotation.size).toEqual([2, 4, 1.5]) // [sy, sx, sz]
    expect(annotation.instance_token).toBe(instance.token)
    expect(instance.first_annotation_token).toBe(nuscenesToken('pca-nuscenes:annotation:cuboid-1'))
  })

  it('категории: таблица slug→nuScenes, label для кастома, сырой id без справочника', () => {
    const tables = mapCuboidsToNuscenesTables(
      baseInput([
        cuboid({ id: 'a', classId: 'car' }),
        cuboid({ id: 'b', classId: 'van' }),
        cuboid({ id: 'c', classId: 'tram' }),
      ])
    )
    const names = (tables['category.json'] ?? []).map((row) => (row as { name: string }).name)

    expect(names).toContain('vehicle.car')
    // car и van сливаются в одну категорию
    expect(names.filter((name) => name === 'vehicle.car')).toHaveLength(1)
    expect(names).toContain('Трамвай')
    expect(names).toHaveLength(2)

    const withoutDict = mapCuboidsToNuscenesTables({
      ...baseInput([cuboid({ classId: 'unknown' })]),
      classes: [],
    })
    expect((withoutDict['category.json']?.[0] as { name: string }).name).toBe('unknown')
  })

  it('токены детерминированы и различаются между объектами', () => {
    const first = mapCuboidsToNuscenesTables(baseInput([cuboid()]))
    const second = mapCuboidsToNuscenesTables(baseInput([cuboid()]))
    expect(first['sample_annotation.json']).toEqual(second['sample_annotation.json'])

    const two = mapCuboidsToNuscenesTables(baseInput([cuboid({ id: 'a' }), cuboid({ id: 'b' })]))
    const tokens = (two['instance.json'] ?? []).map((row) => (row as { token: string }).token)
    expect(new Set(tokens).size).toBe(2)
    for (const token of tokens) {
      expect(token).toMatch(/^[0-9a-f]{32}$/)
    }
  })

  it('пустой список → валидные таблицы с пустыми annotation/instance/category', () => {
    const tables = mapCuboidsToNuscenesTables(baseInput([]))

    expect(tables['sample_annotation.json']).toEqual([])
    expect(tables['instance.json']).toEqual([])
    expect(tables['category.json']).toEqual([])
    expect(tables['scene.json']).toHaveLength(1)
    expect(tables['sample.json']).toHaveLength(1)
  })

  it('rx/ry игнорируются — кватернион только из yaw', () => {
    const withTilt = mapCuboidsToNuscenesTables(baseInput([cuboid({ rotation: [0.5, 0.9, 0] })]))
    const annotation = withTilt['sample_annotation.json']?.[0] as AnnotationRow
    expect(annotation.rotation).toEqual([1, 0, 0, 0])
  })
})

describe('yawToQuaternion', () => {
  it('yaw=0 → identity', () => {
    expect(yawToQuaternion(0)).toEqual([1, 0, 0, 0])
  })

  it('yaw=π/2 → [√2/2, 0, 0, √2/2]', () => {
    const [w, x, y, z] = yawToQuaternion(Math.PI / 2)
    expect(w).toBeCloseTo(Math.SQRT1_2)
    expect(x).toBe(0)
    expect(y).toBe(0)
    expect(z).toBeCloseTo(Math.SQRT1_2)
  })

  it('отрицательный yaw → отрицательная z-компонента', () => {
    expect(yawToQuaternion(-Math.PI / 2)[3]).toBeCloseTo(-Math.SQRT1_2)
  })

  it('норма кватерниона = 1', () => {
    const [w, x, y, z] = yawToQuaternion(1.234)
    expect(w * w + x * x + y * y + z * z).toBeCloseTo(1)
  })
})

describe('nuscenesToken', () => {
  it('32-hex, детерминирован', () => {
    expect(nuscenesToken('pca-nuscenes:sample:x.pcd')).toBe(
      nuscenesToken('pca-nuscenes:sample:x.pcd')
    )
    expect(nuscenesToken('a')).toMatch(/^[0-9a-f]{32}$/)
    expect(nuscenesToken('a')).not.toBe(nuscenesToken('b'))
  })
})
