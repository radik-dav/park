import { describe, expect, it } from 'vitest'

import { hitTestRectHandle, hitTestShape, hitTestVertex } from './image-hit-test'

describe('image hit testing', () => {
  it('находит polygon interior', () => {
    const polygon = {
      type: 'polygon' as const,
      polygon: {
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 0, y: 10 },
        ],
      },
    }

    expect(hitTestShape(polygon, { x: 2, y: 2 }, 0.5)).toBe('body')
    expect(hitTestShape(polygon, { x: 20, y: 20 }, 0.5)).toBeNull()
  })

  it('использует расстояние до сегментов polyline и радиус point', () => {
    const line = {
      type: 'polyline' as const,
      polyline: {
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
      },
    }

    expect(hitTestShape(line, { x: 5, y: 0.4 }, 0.5)).toBe('body')
    expect(hitTestShape(line, { x: 5, y: 2 }, 0.5)).toBeNull()
    expect(hitTestShape({ type: 'point', point: { x: 5, y: 5 } }, { x: 6, y: 5 }, 1)).toBe('body')
  })

  it('учитывает внутреннюю область rect и его границу', () => {
    const shape = { type: 'rect' as const, rect: { x: 10, y: 10, width: 20, height: 20 } }

    expect(hitTestShape(shape, { x: 15, y: 15 }, 0.5)).toBe('body')
    expect(hitTestShape(shape, { x: 30, y: 30 }, 0.5)).toBe('body')
    expect(hitTestShape(shape, { x: 31, y: 15 }, 0.5)).toBeNull()
  })

  it('возвращает rect handle и polygon vertex независимо от body', () => {
    const rect = { x: 10, y: 10, width: 20, height: 20 }
    expect(hitTestRectHandle(rect, { x: 30, y: 30 }, 1)).toBe('se')
    expect(hitTestRectHandle(rect, { x: 20, y: 20 }, 1)).toBeNull()

    const shape = {
      type: 'polygon' as const,
      polygon: {
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 0, y: 10 },
        ],
      },
    }
    expect(hitTestVertex(shape, { x: 10.5, y: 0 }, 1)).toBe(1)
    expect(hitTestVertex(shape, { x: 5, y: 5 }, 1)).toBeNull()
  })

  it('сохраняет экранный допуск при пересчёте через scale', () => {
    const line = {
      type: 'polyline' as const,
      polyline: {
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
      },
    }
    const scale = 4
    const tolerance = 8 / scale

    expect(hitTestShape(line, { x: 50, y: 1.9 }, tolerance)).toBe('body')
    expect(hitTestShape(line, { x: 50, y: 2.1 }, tolerance)).toBeNull()
  })
})
