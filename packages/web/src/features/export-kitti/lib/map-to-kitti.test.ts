import { describe, expect, it } from 'vitest'

import type { ClassDefinition } from '@/entities/annotation-class'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'

import { mapCuboidsToKitti, normalizeAngle } from './map-to-kitti'

const CLASSES: ClassDefinition[] = [{ id: 'tram', label: 'Трамвай', color: '#aa00ff' }]

function cuboid(partial: Partial<CuboidAnnotation> = {}): CuboidAnnotation {
  return {
    id: 'cuboid-1',
    classId: 'car',
    position: [1.5, 0, 2],
    rotation: [0, 0, 0],
    scale: [4, 2, 1.5],
    ...partial,
  }
}

describe('mapCuboidsToKitti', () => {
  it('формирует строку KITTI: тип, заглушки 2D, размеры, z нижней грани', () => {
    const line = mapCuboidsToKitti([cuboid()], [])

    // type trunc occl alpha bbox(4) h w l x y z rotY
    expect(line).toBe('Car 0.00 0 0.00 0 0 0 0 1.50 2.00 4.00 1.50 0.00 1.25 0.00')
  })

  it('z — центр нижней грани: pz − sz/2', () => {
    const line = mapCuboidsToKitti([cuboid({ position: [0, 0, 0.75] })], [])
    expect(line.split(' ')[13]).toBe('0.00') // 0.75 − 1.5/2
  })

  it('rotation_y = −yaw_z, alpha дублирует rotation_y', () => {
    const line = mapCuboidsToKitti([cuboid({ rotation: [0, 0, Math.PI / 2] })], [])
    const fields = line.split(' ')
    expect(fields[14]).toBe((-Math.PI / 2).toFixed(2)) // rotation_y
    expect(fields[3]).toBe(fields[14]) // alpha
  })

  it('нормализует rotation_y в (-π, π]', () => {
    const line = mapCuboidsToKitti([cuboid({ rotation: [0, 0, -Math.PI * 1.5] })], [])
    // −(−1.5π) = 1.5π → wrap → −0.5π
    expect(line.split(' ')[14]).toBe((-Math.PI / 2).toFixed(2))
  })

  it('rx/ry игнорируются — KITTI-боксы вертикальные', () => {
    const withTilt = mapCuboidsToKitti([cuboid({ rotation: [0.3, 0.7, 0] })], [])
    const withoutTilt = mapCuboidsToKitti([cuboid({ rotation: [0, 0, 0] })], [])
    expect(withTilt).toBe(withoutTilt)
  })

  it('маппит классы: таблица → label → сырой id', () => {
    expect(mapCuboidsToKitti([cuboid({ classId: 'pedestrian' })], []).split(' ')[0]).toBe(
      'Pedestrian'
    )
    expect(mapCuboidsToKitti([cuboid({ classId: 'tram' })], CLASSES).split(' ')[0]).toBe('Трамвай')
    expect(mapCuboidsToKitti([cuboid({ classId: 'unknown' })], []).split(' ')[0]).toBe('unknown')
  })

  it('несколько объектов — по строке на объект, без хвостового переноса', () => {
    const text = mapCuboidsToKitti([cuboid({ id: 'a' }), cuboid({ id: 'b', classId: 'van' })], [])
    const lines = text.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]?.startsWith('Car ')).toBe(true)
    expect(lines[1]?.startsWith('Van ')).toBe(true)
    expect(text.endsWith('\n')).toBe(false)
  })

  it('пустой список → пустая строка', () => {
    expect(mapCuboidsToKitti([], [])).toBe('')
  })

  it('не отдаёт «-0.00»', () => {
    const line = mapCuboidsToKitti([cuboid({ position: [-0.0001, 0, 0.75] })], [])
    expect(line).not.toContain('-0.00')
  })
})

describe('normalizeAngle', () => {
  it('оставляет углы внутри диапазона', () => {
    expect(normalizeAngle(1)).toBeCloseTo(1)
    expect(normalizeAngle(-3)).toBeCloseTo(-3)
  })

  it('оборачивает через ±π', () => {
    expect(normalizeAngle(Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2)
    expect(normalizeAngle(-Math.PI * 1.5)).toBeCloseTo(Math.PI / 2)
    expect(normalizeAngle(Math.PI * 3)).toBeCloseTo(Math.PI)
  })
})
