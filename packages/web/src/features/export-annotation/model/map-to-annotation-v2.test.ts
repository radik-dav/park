import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import Ajv from 'ajv'
import { describe, expect, it } from 'vitest'

import type { AnnotationV2Document } from '@/entities/annotation'
import type { ClassDefinition } from '@/entities/annotation-class'

import { mapToAnnotationV2 } from './map-to-annotation-v2'

function loadPcaAnnotationV2Schema(): object {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../')
  const schemaPath = resolve(repoRoot, 'docs/schemas/pca-annotation.v2.schema.json')
  const raw = readFileSync(schemaPath, 'utf8')
  return JSON.parse(raw) as object
}

const ajv = new Ajv({ allErrors: true, strict: false })
const validateAnnotationV2 = ajv.compile(loadPcaAnnotationV2Schema())

const CAR: ClassDefinition = { id: 'car', label: 'Автомобиль', color: '#3b82f6' }
const PEDESTRIAN: ClassDefinition = { id: 'pedestrian', label: 'Пешеход', color: '#ef4444' }

function expectValidAnnotationV2(document: AnnotationV2Document): void {
  const valid = validateAnnotationV2(document)
  if (!valid) {
    throw new Error(
      `Документ не прошёл валидацию pca-annotation.v2: ${ajv.errorsText(validateAnnotationV2.errors)}`
    )
  }
}

describe('mapToAnnotationV2', () => {
  it('пишет class {id} и встраивает только использованные classDefinitions', () => {
    const document = mapToAnnotationV2({
      sceneId: 'scene-test-uuid',
      fileName: 'demo.ply',
      format: 'ply',
      classes: [CAR, PEDESTRIAN],
      cuboids: [
        {
          id: 'cuboid-1',
          classId: 'car',
          position: [1, 2, 3],
          rotation: [0, 0, 0.5],
          scale: [4, 2, 1.5],
        },
      ],
    })

    expect(document.formatVersion).toBe('2.0.0')
    expect(document.scene).toMatchObject({
      sourcePointCloud: { relativePath: 'demo.ply', format: 'ply' },
    })
    expect(document.objects).toHaveLength(1)
    expect(document.objects[0]?.class).toEqual({ id: 'car' })
    expect(document.classDefinitions).toEqual([
      { id: 'car', label: 'Автомобиль', color: '#3b82f6' },
    ])
    expectValidAnnotationV2(document)
  })

  it('для класса вне справочника — защитный fallback {label} без classDefinitions', () => {
    const document = mapToAnnotationV2({
      sceneId: 'scene-test-uuid',
      fileName: 'demo.ply',
      format: 'ply',
      classes: [CAR],
      cuboids: [
        {
          id: 'cuboid-1',
          classId: 'Транспорт',
          position: [1, 2, 3],
          rotation: [0, 0, 0.5],
          scale: [4, 2, 1.5],
        },
      ],
    })

    expect(document.objects[0]?.class).toEqual({ label: 'Транспорт' })
    expect(document.classDefinitions).toEqual([])
    expectValidAnnotationV2(document)
  })

  it('допускает пустой список objects', () => {
    const document = mapToAnnotationV2({
      sceneId: 'scene-empty',
      fileName: 'empty.pcd',
      format: 'pcd',
      classes: [],
      cuboids: [],
    })

    expect(document.objects).toHaveLength(0)
    expectValidAnnotationV2(document)
  })

  it('пишет export.annotator, когда пользователь известен (issue #58)', () => {
    const document = mapToAnnotationV2({
      sceneId: 'scene-auth',
      fileName: 'auth.pcd',
      format: 'pcd',
      classes: [],
      cuboids: [],
      annotator: 'owner',
    })

    expect(document.export?.annotator).toBe('owner')
    expectValidAnnotationV2(document)
  })

  it('без пользователя поле export.annotator отсутствует', () => {
    const document = mapToAnnotationV2({
      sceneId: 'scene-auth',
      fileName: 'auth.pcd',
      format: 'pcd',
      classes: [],
      cuboids: [],
    })

    expect(document.export !== undefined && 'annotator' in document.export).toBe(false)
    expectValidAnnotationV2(document)
  })

  it('сохраняет исходный документ и объекты вне возможностей редактора', () => {
    const sourceDocument: AnnotationV2Document = {
      formatVersion: '2.0.0',
      scene: {
        id: 'source-scene',
        name: 'Исходная сцена',
        sourcePointCloud: { uri: 's3://bucket/source.pcd', format: 'pcd' },
        metadata: { lengthUnit: 'cm', upAxis: '-y', sensor: 'lidar-64' },
      },
      classDefinitions: [CAR, { id: 'sign', label: 'Знак', color: '#ffffff' }],
      tags: ['night', 'highway'],
      objects: [
        {
          id: 'editable',
          class: { id: 'car' },
          attributes: { confidence: 0.9, verified: true },
          timestamps: { createdAt: '2026-01-01T00:00:00Z' },
          shape: {
            type: 'cuboid',
            cuboid: {
              center: { x: 1, y: 2, z: 3 },
              size: { x: 4, y: 5, z: 6 },
              rotation: {
                type: 'euler-xyz-radians',
                eulerXyz: { x: 0, y: 0, z: 0 },
              },
            },
          },
        },
        {
          id: 'quaternion',
          class: { id: 'car' },
          attributes: { source: 'external' },
          shape: {
            type: 'cuboid',
            cuboid: {
              center: { x: 7, y: 8, z: 9 },
              size: { x: 1, y: 2, z: 3 },
              rotation: { type: 'quaternion-wxyz', wxyz: { w: 1, x: 0, y: 0, z: 0 } },
            },
          },
        },
        {
          id: 'rect',
          class: { id: 'sign' },
          shape: { type: 'rect', rect: { x: 1, y: 2, width: 30, height: 40 } },
        },
      ],
    }

    const document = mapToAnnotationV2({
      sourceDocument,
      sceneId: 'source-scene',
      fileName: 'source.pcd',
      format: 'pcd',
      classes: [CAR],
      cuboids: [
        {
          id: 'editable',
          classId: 'car',
          position: [1, 2, 3],
          rotation: [0, 0, 0],
          scale: [4, 5, 6],
        },
      ],
    })

    expect(document.scene).toEqual(sourceDocument.scene)
    expect(document.tags).toEqual(['night', 'highway'])
    expect(document.classDefinitions).toEqual(sourceDocument.classDefinitions)
    expect(document.objects).toEqual(sourceDocument.objects)
    expectValidAnnotationV2(document)
  })

  it('применяет изменения и удаления editor-managed cuboids без потери их полей', () => {
    const sourceDocument: AnnotationV2Document = {
      formatVersion: '2.0.0',
      scene: {
        id: 'source-scene',
        sourcePointCloud: { relativePath: 'source.pcd', format: 'pcd' },
      },
      objects: [
        {
          id: 'edited',
          class: { id: 'car' },
          attributes: { confidence: 0.8 },
          timestamps: {
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-02T00:00:00Z',
          },
          shape: {
            type: 'cuboid',
            cuboid: {
              center: { x: 0, y: 0, z: 0 },
              size: { x: 1, y: 1, z: 1 },
              rotation: {
                type: 'euler-xyz-radians',
                eulerXyz: { x: 0, y: 0, z: 0 },
              },
            },
          },
        },
        {
          id: 'deleted',
          class: { id: 'pedestrian' },
          shape: {
            type: 'cuboid',
            cuboid: {
              center: { x: 5, y: 5, z: 5 },
              size: { x: 1, y: 1, z: 1 },
              rotation: {
                type: 'euler-xyz-radians',
                eulerXyz: { x: 0, y: 0, z: 0 },
              },
            },
          },
        },
      ],
    }

    const document = mapToAnnotationV2({
      sourceDocument,
      sceneId: 'source-scene',
      fileName: 'source.pcd',
      format: 'pcd',
      classes: [CAR, PEDESTRIAN],
      cuboids: [
        {
          id: 'edited',
          classId: 'pedestrian',
          position: [10, 20, 30],
          rotation: [0.1, 0.2, 0.3],
          scale: [2, 3, 4],
        },
      ],
    })

    expect(document.objects).toEqual([
      {
        ...sourceDocument.objects[0],
        class: { id: 'pedestrian' },
        shape: {
          type: 'cuboid',
          cuboid: {
            center: { x: 10, y: 20, z: 30 },
            size: { x: 2, y: 3, z: 4 },
            rotation: {
              type: 'euler-xyz-radians',
              eulerXyz: { x: 0.1, y: 0.2, z: 0.3 },
            },
          },
        },
      },
    ])
    expectValidAnnotationV2(document)
  })

  it('приоритетно применяет изменённые label/color editor classDefinitions', () => {
    const sourceDocument: AnnotationV2Document = {
      formatVersion: '2.0.0',
      scene: {
        id: 'source-scene',
        sourcePointCloud: { relativePath: 'source.pcd', format: 'pcd' },
      },
      classDefinitions: [CAR, { id: 'sign', label: 'Знак', color: '#ffffff' }],
      objects: [
        {
          id: 'edited',
          class: { id: 'car' },
          shape: {
            type: 'cuboid',
            cuboid: {
              center: { x: 0, y: 0, z: 0 },
              size: { x: 1, y: 1, z: 1 },
              rotation: {
                type: 'euler-xyz-radians',
                eulerXyz: { x: 0, y: 0, z: 0 },
              },
            },
          },
        },
      ],
    }
    const editedCar: ClassDefinition = {
      ...CAR,
      label: 'Легковой автомобиль',
      color: '#123456',
    }

    const document = mapToAnnotationV2({
      sourceDocument,
      sceneId: 'source-scene',
      fileName: 'source.pcd',
      format: 'pcd',
      classes: [editedCar],
      cuboids: [
        {
          id: 'edited',
          classId: 'car',
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
        },
      ],
    })

    expect(document.classDefinitions).toEqual([
      editedCar,
      { id: 'sign', label: 'Знак', color: '#ffffff' },
    ])
    expectValidAnnotationV2(document)
  })
})
