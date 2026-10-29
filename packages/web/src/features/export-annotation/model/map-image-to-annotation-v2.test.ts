import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import Ajv from 'ajv'
import { describe, expect, it } from 'vitest'

import type { AnnotationV2Document } from '@/entities/annotation'
import type { ClassDefinition } from '@/entities/annotation-class'

import { mapImageToAnnotationV2 } from './map-image-to-annotation-v2'

const CAR: ClassDefinition = { id: 'car', label: 'Автомобиль', color: '#ff0000' }
const ROAD: ClassDefinition = { id: 'road', label: 'Дорога', color: '#00ff00' }

const sourceDocument: AnnotationV2Document = {
  formatVersion: '2.0.0',
  scene: {
    id: 'image',
    sourceImage: { relativePath: 'image.png', width: 100, height: 80 },
    metadata: { camera: 'front' },
  },
  classDefinitions: [CAR],
  tags: ['road'],
  objects: [
    {
      id: 'rect',
      class: { id: 'car' },
      attributes: { verified: true },
      shape: { type: 'rect', rect: { x: 1, y: 2, width: 10, height: 20 } },
    },
    {
      id: 'deleted',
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

function expectValid(document: AnnotationV2Document): void {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../')
  const schema = JSON.parse(
    readFileSync(resolve(repoRoot, 'docs/schemas/pca-annotation.v2.schema.json'), 'utf8')
  ) as object
  const ajv = new Ajv({ allErrors: true, strict: false })
  const validate = ajv.compile(schema)
  expect(validate(document), ajv.errorsText(validate.errors)).toBe(true)
}

describe('mapImageToAnnotationV2', () => {
  it('применяет edits/deletes и сохраняет unsupported objects, tags и attributes', () => {
    const document = mapImageToAnnotationV2({
      objects: [
        {
          id: 'rect',
          classId: 'car',
          attributes: { verified: true },
          shape: { type: 'rect', rect: { x: 5, y: 6, width: 10, height: 20 } },
        },
      ],
      tags: ['road'],
      classes: [CAR, ROAD],
      sceneId: 'image',
      fileName: 'image.png',
      width: 100,
      height: 80,
      sourceDocument,
      annotator: 'owner',
    })

    expect(document.objects.map((object) => object.id)).toEqual(['rect', 'external'])
    expect(document.objects[0]).toMatchObject({
      attributes: { verified: true },
      shape: { rect: { x: 5, y: 6 } },
    })
    expect(document.tags).toEqual(['road'])
    expect(document.classDefinitions).toEqual([CAR, ROAD])
    expect(document.export?.annotator).toBe('owner')
    expect(document.scene).toEqual(sourceDocument.scene)
    expectValid(document)
  })

  it('не перезаписывает unsupported object при конфликте id', () => {
    expect(() =>
      mapImageToAnnotationV2({
        objects: [
          {
            id: 'external',
            classId: 'car',
            shape: { type: 'point', point: { x: 1, y: 1 } },
          },
        ],
        tags: [],
        classes: [CAR],
        sceneId: 'image',
        fileName: 'image.png',
        width: 100,
        height: 80,
        sourceDocument,
      })
    ).toThrow('имеет неподдерживаемый редактором тип')
  })

  it('создаёт image source для новой сцены и fallback label для неизвестного класса', () => {
    const document = mapImageToAnnotationV2({
      objects: [
        {
          id: 'new',
          classId: 'Свободный класс',
          shape: { type: 'point', point: { x: 1, y: 1 } },
        },
      ],
      tags: [],
      classes: [],
      sceneId: 'new-image',
      fileName: 'new.png',
      width: 20,
      height: 10,
    })

    expect(document.scene).toEqual({
      id: 'new-image',
      name: 'new.png',
      sourceImage: { relativePath: 'new.png', width: 20, height: 10 },
    })
    expect(document.objects[0]?.class).toEqual({ label: 'Свободный класс' })
    expectValid(document)
  })
})
