import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import Ajv from 'ajv'
import { describe, expect, it } from 'vitest'

import type { ClassDefinition } from '@/entities/annotation-class'

import { mapToAnnotationV1, type AnnotationV1 } from './map-to-annotation-v1'

function loadPcaAnnotationV1Schema(): object {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../')
  const schemaPath = resolve(repoRoot, 'docs/schemas/pca-annotation.v1.schema.json')
  const raw = readFileSync(schemaPath, 'utf8')
  return JSON.parse(raw) as object
}

const ajv = new Ajv({ allErrors: true, strict: false })
const validateAnnotationV1 = ajv.compile(loadPcaAnnotationV1Schema())

const CAR: ClassDefinition = { id: 'car', label: 'Автомобиль', color: '#3b82f6' }
const PEDESTRIAN: ClassDefinition = { id: 'pedestrian', label: 'Пешеход', color: '#ef4444' }

function expectValidAnnotationV1(document: AnnotationV1): void {
  const valid = validateAnnotationV1(document)
  if (!valid) {
    throw new Error(
      `Документ не прошёл валидацию pca-annotation.v1: ${ajv.errorsText(validateAnnotationV1.errors)}`
    )
  }
}

describe('mapToAnnotationV1', () => {
  it('пишет class {id} и встраивает только использованные classDefinitions', () => {
    const document = mapToAnnotationV1({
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

    expect(document.formatVersion).toBe('1.0.0')
    expect(document.scene.sourcePointCloud.format).toBe('ply')
    expect(document.objects).toHaveLength(1)
    expect(document.objects[0]?.class).toEqual({ id: 'car' })
    expect(document.classDefinitions).toEqual([
      { id: 'car', label: 'Автомобиль', color: '#3b82f6' },
    ])
    expectValidAnnotationV1(document)
  })

  it('для класса вне справочника — защитный fallback {label} без classDefinitions', () => {
    const document = mapToAnnotationV1({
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
    expectValidAnnotationV1(document)
  })

  it('допускает пустой список objects', () => {
    const document = mapToAnnotationV1({
      sceneId: 'scene-empty',
      fileName: 'empty.pcd',
      format: 'pcd',
      classes: [],
      cuboids: [],
    })

    expect(document.objects).toHaveLength(0)
    expectValidAnnotationV1(document)
  })

  it('пишет export.annotator, когда пользователь известен (issue #58)', () => {
    const document = mapToAnnotationV1({
      sceneId: 'scene-auth',
      fileName: 'auth.pcd',
      format: 'pcd',
      classes: [],
      cuboids: [],
      annotator: 'owner',
    })

    expect(document.export.annotator).toBe('owner')
    expectValidAnnotationV1(document)
  })

  it('без пользователя поле export.annotator отсутствует', () => {
    const document = mapToAnnotationV1({
      sceneId: 'scene-auth',
      fileName: 'auth.pcd',
      format: 'pcd',
      classes: [],
      cuboids: [],
    })

    expect('annotator' in document.export).toBe(false)
    expectValidAnnotationV1(document)
  })
})
