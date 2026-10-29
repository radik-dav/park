import { describe, expect, it, vi } from 'vitest'

import { drawImageAnnotations } from './draw-image-annotations'

function createContext(): CanvasRenderingContext2D {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    strokeRect: vi.fn(),
    rect: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    setLineDash: vi.fn(),
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D
}

const transform = { scale: 2, offsetX: 0, offsetY: 0 }

describe('drawImageAnnotations', () => {
  it('рисует rect и handles только для выбранного объекта', () => {
    const context = createContext()
    drawImageAnnotations(context, {
      objects: [
        {
          id: 'rect',
          classId: 'car',
          shape: { type: 'rect', rect: { x: 1, y: 2, width: 10, height: 20 } },
        },
      ],
      draft: null,
      selectedId: 'rect',
      classes: [{ id: 'car', label: 'Автомобиль', color: '#ff0000' }],
      transform,
    })

    expect(vi.spyOn(context, 'strokeRect')).toHaveBeenCalledWith(1, 2, 10, 20)
    expect(context.strokeStyle).toBe('#ff0000')
    expect(context.lineWidth).toBe(0.75)
    const arc = vi.spyOn(context, 'arc')
    expect(arc).toHaveBeenCalledTimes(4)
    expect(arc).toHaveBeenCalledWith(11, 22, 2, 0, Math.PI * 2)
  })

  it('закрывает polygon и рисует polyline без closePath', () => {
    const polygonContext = createContext()
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ]
    drawImageAnnotations(polygonContext, {
      objects: [{ id: 'polygon', classId: 'car', shape: { type: 'polygon', polygon: { points } } }],
      draft: null,
      selectedId: null,
      classes: [],
      transform,
    })
    expect(vi.spyOn(polygonContext, 'closePath')).toHaveBeenCalled()

    const lineContext = createContext()
    drawImageAnnotations(lineContext, {
      objects: [
        {
          id: 'line',
          classId: 'car',
          shape: { type: 'polyline', polyline: { points: points.slice(0, 2) } },
        },
      ],
      draft: null,
      selectedId: null,
      classes: [],
      transform,
    })
    expect(vi.spyOn(lineContext, 'closePath')).not.toHaveBeenCalled()
    expect(vi.spyOn(lineContext, 'stroke')).toHaveBeenCalled()
  })

  it('рисует draft без добавления handles', () => {
    const context = createContext()
    drawImageAnnotations(context, {
      objects: [],
      draft: {
        type: 'rect',
        start: { x: 10, y: 10 },
        current: { x: 2, y: 4 },
      },
      selectedId: null,
      classes: [],
      transform,
    })

    expect(vi.spyOn(context, 'strokeRect')).toHaveBeenCalledWith(2, 4, 8, 6)
    expect(vi.spyOn(context, 'setLineDash')).toHaveBeenCalled()
    expect(vi.spyOn(context, 'arc')).not.toHaveBeenCalled()
  })
})
