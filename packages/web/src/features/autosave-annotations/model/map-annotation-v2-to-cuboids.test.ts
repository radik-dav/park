import { describe, expect, it } from 'vitest'

import { mapAnnotationV2ToCuboids } from './map-annotation-v2-to-cuboids'

const CUBOID_SHAPE = {
  type: 'cuboid' as const,
  cuboid: {
    center: { x: 1, y: 2, z: 3 },
    size: { x: 4, y: 5, z: 6 },
    rotation: {
      type: 'euler-xyz-radians' as const,
      eulerXyz: { x: 0.1, y: 0.2, z: 0.3 },
    },
  },
}

describe('mapAnnotationV2ToCuboids', () => {
  it('маппит ссылку {id} в classId как есть', () => {
    const { cuboids, labelRefs } = mapAnnotationV2ToCuboids({
      objects: [{ id: 'cuboid-1', class: { id: 'car' }, shape: CUBOID_SHAPE }],
    })

    expect(cuboids).toEqual([
      {
        id: 'cuboid-1',
        classId: 'car',
        position: [1, 2, 3],
        rotation: [0.1, 0.2, 0.3],
        scale: [4, 5, 6],
      },
    ])
    expect(labelRefs).toEqual([])
  })

  it('свободный label → classId-сырьё + запись в labelRefs для авто-регистрации', () => {
    const { cuboids, labelRefs } = mapAnnotationV2ToCuboids({
      objects: [{ id: 'cuboid-1', class: { label: 'Авто' }, shape: CUBOID_SHAPE }],
    })

    expect(cuboids[0]?.classId).toBe('Авто')
    expect(labelRefs).toEqual([{ cuboidId: 'cuboid-1', label: 'Авто' }])
  })

  it('извлекает документные classDefinitions', () => {
    const { definitions } = mapAnnotationV2ToCuboids({
      classDefinitions: [
        { id: 'car', label: 'Автомобиль', color: '#3b82f6' },
        { id: 'sign', label: 'Знак' },
      ],
      objects: [],
    })

    expect(definitions).toEqual([
      { id: 'car', label: 'Автомобиль', color: '#3b82f6' },
      { id: 'sign', label: 'Знак' },
    ])
  })

  it('не передаёт 2D-объекты в point-cloud editor', () => {
    const { cuboids, labelRefs } = mapAnnotationV2ToCuboids({
      objects: [
        {
          id: 'rect-1',
          class: { label: 'Плоский объект' },
          shape: { type: 'rect', rect: { x: 0, y: 0, width: 10, height: 20 } },
        },
        { id: 'cuboid-1', class: { id: 'car' }, shape: CUBOID_SHAPE },
      ],
    })

    expect(cuboids.map((cuboid) => cuboid.id)).toEqual(['cuboid-1'])
    expect(labelRefs).toEqual([])
  })
})
