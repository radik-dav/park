import { describe, expect, it } from 'vitest'

import { mapImageToYolo } from './map-to-yolo'

const classes = [
  { id: 'car', label: 'Машина', color: '#ff0000' },
  { id: 'person', label: 'Человек', color: '#00ff00' },
] as const

describe('mapImageToYolo', () => {
  it('нормализует rect по размерам изображения и использует индекс classes.txt', () => {
    const result = mapImageToYolo({
      width: 200,
      height: 100,
      classes,
      objects: [
        {
          id: 'rect-car',
          classId: 'car',
          shape: { type: 'rect', rect: { x: 10, y: 20, width: 100, height: 50 } },
        },
        {
          id: 'rect-person',
          classId: 'person',
          shape: { type: 'rect', rect: { x: 100, y: 0, width: 40, height: 20 } },
        },
      ],
    })

    expect(result.labels).toBe('0 0.3 0.45 0.5 0.5\n1 0.6 0.1 0.2 0.2\n')
    expect(result.classesText).toBe('Машина\nЧеловек\n')
  })

  it('не экспортирует polygon/polyline/point и сохраняет пустой labels-файл', () => {
    const result = mapImageToYolo({
      width: 200,
      height: 100,
      classes,
      objects: [
        {
          id: 'polygon',
          classId: 'car',
          shape: {
            type: 'polygon',
            polygon: {
              points: [
                { x: 0, y: 0 },
                { x: 10, y: 0 },
                { x: 0, y: 10 },
              ],
            },
          },
        },
        {
          id: 'line',
          classId: 'car',
          shape: {
            type: 'polyline',
            polyline: {
              points: [
                { x: 0, y: 0 },
                { x: 1, y: 1 },
              ],
            },
          },
        },
        { id: 'point', classId: 'car', shape: { type: 'point', point: { x: 1, y: 1 } } },
      ],
    })

    expect(result.labels).toBe('')
  })

  it('бросает ошибку при неизвестном classId у rect', () => {
    expect(() =>
      mapImageToYolo({
        width: 200,
        height: 100,
        classes,
        objects: [
          {
            id: 'rect',
            classId: 'unknown-class',
            shape: { type: 'rect', rect: { x: 0, y: 0, width: 10, height: 10 } },
          },
        ],
      })
    ).toThrow('Не найден класс unknown-class для экспорта YOLO')
  })
})
