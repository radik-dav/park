import { describe, expect, it } from 'vitest'

import {
  clampPoint,
  moveShapeVertex,
  normalizeRect,
  removeDuplicateTail,
  resizeRect,
  translateShape,
} from './image-geometry'

const bounds = { width: 100, height: 80 }

describe('image geometry', () => {
  it('ограничивает точку границами исходного изображения', () => {
    expect(clampPoint({ x: -5, y: 90 }, bounds)).toEqual({ x: 0, y: 80 })
  })

  it('нормализует отрицательный drag и отсекает rect меньше 1 px', () => {
    expect(normalizeRect({ x: 20, y: 30 }, { x: 10, y: 20 }, bounds)).toEqual({
      x: 10,
      y: 20,
      width: 10,
      height: 10,
    })
    expect(normalizeRect({ x: 1, y: 1 }, { x: 1.5, y: 1 }, bounds)).toBeNull()
  })

  it('перемещает polygon как целое без деформации у границы', () => {
    const shape = {
      type: 'polygon' as const,
      polygon: {
        points: [
          { x: 90, y: 10 },
          { x: 95, y: 10 },
          { x: 95, y: 20 },
        ],
      },
    }

    expect(translateShape(shape, { x: 20, y: 5 }, bounds)).toEqual({
      type: 'polygon',
      polygon: {
        points: [
          { x: 95, y: 15 },
          { x: 100, y: 15 },
          { x: 100, y: 25 },
        ],
      },
    })
  })

  it('перемещает rect в пределах границ без изменения размера', () => {
    const shape = { type: 'rect' as const, rect: { x: 10, y: 10, width: 20, height: 30 } }

    expect(translateShape(shape, { x: -20, y: 100 }, bounds)).toEqual({
      type: 'rect',
      rect: { x: 0, y: 50, width: 20, height: 30 },
    })
  })

  it('нормализует resize и сохраняет минимальный размер', () => {
    expect(
      resizeRect({ x: 10, y: 10, width: 20, height: 20 }, 'se', { x: 5, y: 40 }, bounds)
    ).toEqual({ x: 5, y: 10, width: 5, height: 30 })
    expect(
      resizeRect({ x: 10, y: 10, width: 20, height: 20 }, 'se', { x: 10, y: 10 }, bounds)
    ).toEqual({ x: 10, y: 10, width: 1, height: 1 })
  })

  it('перемещает только выбранную вершину polyline', () => {
    const line = {
      type: 'polyline' as const,
      polyline: {
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
        ],
      },
    }

    expect(moveShapeVertex(line, 1, { x: 120, y: -5 }, bounds)).toEqual({
      type: 'polyline',
      polyline: {
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
      },
    })
  })

  it('удаляет только повторный хвост double-click', () => {
    expect(
      removeDuplicateTail([
        { x: 0, y: 0 },
        { x: 5, y: 5 },
        { x: 5, y: 5 },
      ])
    ).toEqual([
      { x: 0, y: 0 },
      { x: 5, y: 5 },
    ])
  })
})
