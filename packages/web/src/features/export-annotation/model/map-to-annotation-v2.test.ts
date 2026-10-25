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
})
