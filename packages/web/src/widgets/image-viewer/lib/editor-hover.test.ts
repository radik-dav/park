import { describe, expect, it } from 'vitest'

import type { ImageAnnotation } from '@/entities/annotation/model/image-annotation'

import { cursorForHoverTarget, hitTestEditorTarget } from './editor-hover'

const rectObject: ImageAnnotation = {
  id: 'rect-1',
  classId: 'car',
  shape: { type: 'rect', rect: { x: 0, y: 0, width: 10, height: 10 } },
}

const polygonObject: ImageAnnotation = {
  id: 'polygon-1',
  classId: 'road',
  shape: {
    type: 'polygon',
    polygon: {
      points: [
        { x: 20, y: 20 },
        { x: 30, y: 20 },
        { x: 30, y: 30 },
        { x: 20, y: 30 },
      ],
    },
  },
}

const objects = [rectObject, polygonObject]

describe('hitTestEditorTarget', () => {
  it('находит handle выбранного rect', () => {
    expect(hitTestEditorTarget(objects, 'rect-1', { x: 0, y: 0 }, 1)).toEqual({
      kind: 'handle',
      id: 'rect-1',
      handle: 'nw',
    })
    expect(hitTestEditorTarget(objects, 'rect-1', { x: 10, y: 10 }, 1)).toEqual({
      kind: 'handle',
      id: 'rect-1',
      handle: 'se',
    })
  })

  it('находит вершину выбранного polygon', () => {
    expect(hitTestEditorTarget(objects, 'polygon-1', { x: 30, y: 20 }, 1)).toEqual({
      kind: 'vertex',
      id: 'polygon-1',
      index: 1,
    })
  })

  it('handle выбранного rect приоритетнее тела другого объекта под ним', () => {
    const overlapped = [
      rectObject,
      {
        id: 'overlay',
        classId: 'car',
        shape: { type: 'point', point: { x: 0, y: 0 } },
      } satisfies ImageAnnotation,
    ]
    expect(hitTestEditorTarget(overlapped, 'rect-1', { x: 0, y: 0 }, 1)).toEqual({
      kind: 'handle',
      id: 'rect-1',
      handle: 'nw',
    })
  })

  it('вершина выбранной фигуры приоритетнее чужого тела под ней', () => {
    const overlapped = [
      polygonObject,
      {
        id: 'overlay',
        classId: 'car',
        shape: { type: 'point', point: { x: 20, y: 20 } },
      } satisfies ImageAnnotation,
    ]
    expect(hitTestEditorTarget(overlapped, 'polygon-1', { x: 20, y: 20 }, 1)).toEqual({
      kind: 'vertex',
      id: 'polygon-1',
      index: 0,
    })
  })

  it('находит вершину выбранного polyline', () => {
    const polyline: ImageAnnotation = {
      id: 'polyline-1',
      classId: 'road',
      shape: {
        type: 'polyline',
        polyline: {
          points: [
            { x: 40, y: 40 },
            { x: 50, y: 40 },
          ],
        },
      },
    }
    const target = hitTestEditorTarget([polyline], 'polyline-1', { x: 50, y: 40 }, 1)
    expect(target).toEqual({ kind: 'vertex', id: 'polyline-1', index: 1 })
    expect(cursorForHoverTarget(target)).toBe('move')
  })

  it('находит тело верхнего объекта при наложении', () => {
    const overlapped = [
      rectObject,
      {
        id: 'overlay',
        classId: 'car',
        shape: { type: 'point', point: { x: 5, y: 5 } },
      } satisfies ImageAnnotation,
    ]
    expect(hitTestEditorTarget(overlapped, null, { x: 5, y: 5 }, 0.1)).toEqual({
      kind: 'body',
      id: 'overlay',
    })
  })

  it('не находит handle без выбранного объекта (handle живёт только у selected)', () => {
    expect(hitTestEditorTarget(objects, null, { x: 0, y: 0 }, 1)).toEqual({
      kind: 'body',
      id: 'rect-1',
    })
  })

  it('возвращает null на пустом месте', () => {
    expect(hitTestEditorTarget(objects, 'rect-1', { x: 100, y: 100 }, 1)).toBeNull()
  })
})

describe('cursorForHoverTarget', () => {
  it('nw/se → nwse-resize, ne/sw → nesw-resize', () => {
    expect(cursorForHoverTarget({ kind: 'handle', id: 'a', handle: 'nw' })).toBe('nwse-resize')
    expect(cursorForHoverTarget({ kind: 'handle', id: 'a', handle: 'se' })).toBe('nwse-resize')
    expect(cursorForHoverTarget({ kind: 'handle', id: 'a', handle: 'ne' })).toBe('nesw-resize')
    expect(cursorForHoverTarget({ kind: 'handle', id: 'a', handle: 'sw' })).toBe('nesw-resize')
  })

  it('вершина и тело → move', () => {
    expect(cursorForHoverTarget({ kind: 'vertex', id: 'a', index: 0 })).toBe('move')
    expect(cursorForHoverTarget({ kind: 'body', id: 'a' })).toBe('move')
  })

  it('промах → null (курсор инструмента)', () => {
    expect(cursorForHoverTarget(null)).toBeNull()
  })
})
