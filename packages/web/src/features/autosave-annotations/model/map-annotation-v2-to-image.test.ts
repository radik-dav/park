import { describe, expect, it } from 'vitest'

import type { AnnotationV2Document } from '@/entities/annotation'

import { mapAnnotationV2ToImage } from './map-annotation-v2-to-image'

const document: AnnotationV2Document = {
  formatVersion: '2.0.0',
  scene: {
    id: 'image',
    sourceImage: { relativePath: 'image.png', width: 100, height: 80 },
  },
  classDefinitions: [{ id: 'car', label: 'Автомобиль', color: '#ff0000' }],
  tags: ['road'],
  objects: [
    {
      id: 'rect',
      class: { id: 'car' },
      attributes: { verified: true },
      timestamps: { createdAt: '2026-01-01T00:00:00Z' },
      shape: { type: 'rect', rect: { x: 1, y: 2, width: 10, height: 20 } },
    },
    {
      id: 'polygon',
      class: { label: 'Разметка' },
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
      class: { id: 'car' },
      shape: {
        type: 'polyline',
        polyline: {
          points: [
            { x: 0, y: 0 },
            { x: 5, y: 5 },
          ],
        },
      },
    },
    {
      id: 'point',
      class: { id: 'car' },
      shape: { type: 'point', point: { x: 4, y: 5 } },
    },
    {
      id: 'external',
      class: { id: 'car' },
      shape: {
        type: 'cuboid',
        cuboid: {
          center: { x: 0, y: 0, z: 0 },
          size: { x: 1, y: 1, z: 1 },
          rotation: { type: 'quaternion-wxyz', wxyz: { w: 1, x: 0, y: 0, z: 0 } },
        },
      },
    },
  ],
}

describe('mapAnnotationV2ToImage', () => {
  it('восстанавливает все image-формы, tags, metadata и пропускает unsupported', () => {
    const restored = mapAnnotationV2ToImage(document)

    expect(restored.objects.map((object) => object.id)).toEqual([
      'rect',
      'polygon',
      'line',
      'point',
    ])
    expect(restored.objects[0]?.attributes).toEqual({ verified: true })
    expect(restored.objects[0]?.timestamps).toEqual({
      createdAt: '2026-01-01T00:00:00Z',
    })
    expect(restored.tags).toEqual(['road'])
    expect(restored.definitions).toEqual(document.classDefinitions)
  })

  it('возвращает label refs для последующей регистрации классов', () => {
    const restored = mapAnnotationV2ToImage(document)

    expect(restored.objects[1]?.classId).toBe('Разметка')
    expect(restored.labelRefs).toEqual([{ objectId: 'polygon', label: 'Разметка' }])
  })
})
