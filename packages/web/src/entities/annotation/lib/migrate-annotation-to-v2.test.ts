import { describe, expect, it } from 'vitest'

import type { AnnotationV1Document, AnnotationV2Document } from '../model/types'
import { migrateAnnotationToV2 } from './migrate-annotation-to-v2'

const v1Document: AnnotationV1Document = {
  formatVersion: '1.0.0',
  scene: {
    id: 'scene-1',
    sourcePointCloud: { relativePath: 'scan.pcd', format: 'pcd' },
    metadata: { lengthUnit: 'm', upAxis: 'z' },
  },
  classDefinitions: [{ id: 'car', label: 'Автомобиль', color: '#3b82f6' }],
  objects: [
    {
      id: 'object-1',
      class: { id: 'car' },
      shape: {
        type: 'cuboid',
        cuboid: {
          center: { x: 1, y: 2, z: 3 },
          size: { x: 4, y: 2, z: 1.5 },
          rotation: {
            type: 'euler-xyz-radians',
            eulerXyz: { x: 0, y: 0, z: 0.5 },
          },
        },
      },
    },
  ],
}

describe('migrateAnnotationToV2', () => {
  it('мигрирует v1 в v2, сохраняя point cloud и cuboid без преобразований', () => {
    const migrated = migrateAnnotationToV2(v1Document)

    expect(migrated.formatVersion).toBe('2.0.0')
    expect(migrated.scene).toBe(v1Document.scene)
    expect(migrated.objects).toBe(v1Document.objects)
    expect(migrated.classDefinitions).toBe(v1Document.classDefinitions)
    expect(v1Document.formatVersion).toBe('1.0.0')
  })

  it('возвращает v2-документ без изменений, включая 2D-геометрию и tags', () => {
    const v2Document: AnnotationV2Document = {
      formatVersion: '2.0.0',
      scene: {
        id: 'image-1',
        sourceImage: { relativePath: 'image.png', width: 640, height: 480 },
      },
      tags: ['reviewed'],
      objects: [
        {
          id: 'rect-1',
          class: { label: 'Объект' },
          shape: { type: 'rect', rect: { x: 1.5, y: 2.5, width: 10, height: 20 } },
        },
      ],
    }

    expect(migrateAnnotationToV2(v2Document)).toBe(v2Document)
  })
})
