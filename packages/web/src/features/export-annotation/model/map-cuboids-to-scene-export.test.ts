import { describe, expect, it } from 'vitest'

import { mapCuboidsToSceneExportArray } from './map-cuboids-to-scene-export'

describe('mapCuboidsToSceneExportArray', () => {
  it('мапит cuboid в объект с полями id, class, position, rotation, size', () => {
    const result = mapCuboidsToSceneExportArray([
      {
        id: 'c-1',
        className: 'Авто',
        position: [1, 2, 3],
        rotation: [0, 0, 0.5],
        scale: [4, 2, 1.5],
      },
    ])

    expect(result).toEqual([
      {
        id: 'c-1',
        class: 'Авто',
        position: [1, 2, 3],
        rotation: [0, 0, 0.5],
        size: [4, 2, 1.5],
      },
    ])
  })

  it('возвращает пустой массив без аннотаций', () => {
    expect(mapCuboidsToSceneExportArray([])).toEqual([])
  })

  it('формирует валидный JSON без ошибок парсинга', () => {
    const payload = mapCuboidsToSceneExportArray([
      {
        id: 'c-2',
        className: 'Пешеход',
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 2],
      },
    ])

    expect(() => JSON.parse(JSON.stringify(payload)) as unknown).not.toThrow()
    const parsed = JSON.parse(JSON.stringify(payload)) as typeof payload
    expect(parsed[0]?.class).toBe('Пешеход')
  })
})
