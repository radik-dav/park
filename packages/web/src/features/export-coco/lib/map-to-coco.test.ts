import { describe, expect, it } from 'vitest'

import { mapImageToCoco } from './map-to-coco'

const classes = [
  { id: 'car', label: 'Машина', color: '#ff0000' },
  { id: 'person', label: 'Человек', color: '#00ff00' },
] as const

describe('mapImageToCoco', () => {
  it('маппит rect в bbox, polygon в segmentation и пропускает остальные формы', () => {
    const result = mapImageToCoco({
      fileName: 'scene.png',
      width: 200,
      height: 100,
      classes,
      objects: [
        {
          id: 'rect',
          classId: 'car',
          shape: { type: 'rect', rect: { x: 10, y: 20, width: 100, height: 50 } },
        },
        {
          id: 'polygon',
          classId: 'person',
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

    expect(result.images).toEqual([{ id: 1, file_name: 'scene.png', width: 200, height: 100 }])
    expect(result.categories).toEqual([
      { id: 1, name: 'Машина' },
      { id: 2, name: 'Человек' },
    ])
    expect(result.annotations).toEqual([
      {
        id: 1,
        image_id: 1,
        category_id: 1,
        bbox: [10, 20, 100, 50],
        area: 5000,
        iscrowd: 0,
      },
      {
        id: 2,
        image_id: 1,
        category_id: 2,
        segmentation: [[0, 0, 10, 0, 0, 10]],
        bbox: [0, 0, 10, 10],
        area: 50,
        iscrowd: 0,
      },
    ])
  })

  it('возвращает валидный пустой список аннотаций и сохраняет минимальные info/licenses', () => {
    const result = mapImageToCoco({
      fileName: 'empty.webp',
      width: 640,
      height: 480,
      classes,
      objects: [],
    })

    expect(result.annotations).toEqual([])
    expect(result.info).toEqual({ description: 'ПАРК COCO export' })
    expect(result.licenses).toEqual([])
  })

  it('бросает ошибку при неизвестном classId у экспортируемой формы', () => {
    expect(() =>
      mapImageToCoco({
        fileName: 'scene.png',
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
    ).toThrow('Не найден класс unknown-class для экспорта COCO')
  })

  it('пропускает неэкспортируемые формы до поиска класса', () => {
    const result = mapImageToCoco({
      fileName: 'scene.png',
      width: 200,
      height: 100,
      classes,
      objects: [
        {
          id: 'line',
          classId: 'unknown-class',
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
      ],
    })

    expect(result.annotations).toEqual([])
  })
})
