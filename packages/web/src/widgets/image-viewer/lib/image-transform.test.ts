import { describe, expect, it } from 'vitest'

import {
  createFitTransform,
  panTransform,
  screenToWorld,
  worldToScreen,
  zoomTransformAt,
} from './image-transform'

describe('image transform', () => {
  it('центрирует изображение и вписывает его в viewport', () => {
    const transform = createFitTransform(200, 100, 400, 400)

    expect(transform).toEqual({ scale: 2, offsetX: 0, offsetY: 100 })
    expect(worldToScreen(transform, { x: 100, y: 50 })).toEqual({ x: 200, y: 200 })
  })

  it('ограничивает fit маленького изображения максимальным масштабом', () => {
    expect(createFitTransform(1, 1, 1000, 1000)).toEqual({
      scale: 100,
      offsetX: 450,
      offsetY: 450,
    })
  })

  it('не сбрасывает масштаб после fit при первом зуме', () => {
    const fitted = createFitTransform(1, 1, 1000, 1000)
    const cursor = { x: 500, y: 500 }
    const worldBefore = screenToWorld(fitted, cursor)

    const zoomed = zoomTransformAt(fitted, cursor, 1.01)

    expect(zoomed.scale).toBe(100)
    expect(worldToScreen(zoomed, worldBefore)).toEqual(cursor)
  })

  it('обратно преобразует screen-координаты в world', () => {
    const transform = { scale: 2, offsetX: 10, offsetY: 20 }

    expect(screenToWorld(transform, worldToScreen(transform, { x: 7, y: 9 }))).toEqual({
      x: 7,
      y: 9,
    })
  })

  it('сохраняет world-точку под курсором при зуме', () => {
    const initial = { scale: 1, offsetX: 20, offsetY: 30 }
    const cursor = { x: 120, y: 130 }
    const worldBefore = screenToWorld(initial, cursor)
    const zoomed = zoomTransformAt(initial, cursor, 1.5)

    expect(zoomed.scale).toBe(1.5)
    expect(worldToScreen(zoomed, worldBefore)).toEqual(cursor)
  })

  it('сдвигает изображение при панорамировании', () => {
    expect(panTransform({ scale: 2, offsetX: 10, offsetY: 20 }, 5, -3)).toEqual({
      scale: 2,
      offsetX: 15,
      offsetY: 17,
    })
  })
})
