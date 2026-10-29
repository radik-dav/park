import type { AnnotationPoint2D, RectAnnotationShape } from '@/entities/annotation'
import type { ImageAnnotationShape } from '@/entities/annotation/model/image-annotation'

export interface ImageBounds {
  readonly width: number
  readonly height: number
}

export type RectHandle = 'nw' | 'ne' | 'sw' | 'se'
type Rect = RectAnnotationShape['rect']

export function clampPoint(point: AnnotationPoint2D, bounds: ImageBounds): AnnotationPoint2D {
  return {
    x: Math.min(bounds.width, Math.max(0, point.x)),
    y: Math.min(bounds.height, Math.max(0, point.y)),
  }
}

export function normalizeRect(
  start: AnnotationPoint2D,
  end: AnnotationPoint2D,
  bounds: ImageBounds
): Rect | null {
  const a = clampPoint(start, bounds)
  const b = clampPoint(end, bounds)
  const rect = {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  }
  return rect.width >= 1 && rect.height >= 1 ? rect : null
}

function translationDelta(
  points: readonly AnnotationPoint2D[],
  delta: AnnotationPoint2D,
  bounds: ImageBounds
): AnnotationPoint2D {
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  return {
    x: Math.min(bounds.width - Math.max(...xs), Math.max(-Math.min(...xs), delta.x)),
    y: Math.min(bounds.height - Math.max(...ys), Math.max(-Math.min(...ys), delta.y)),
  }
}

export function translateShape(
  shape: ImageAnnotationShape,
  delta: AnnotationPoint2D,
  bounds: ImageBounds
): ImageAnnotationShape {
  if (shape.type === 'rect') {
    const applied = translationDelta(
      [
        { x: shape.rect.x, y: shape.rect.y },
        {
          x: shape.rect.x + shape.rect.width,
          y: shape.rect.y + shape.rect.height,
        },
      ],
      delta,
      bounds
    )
    return {
      ...shape,
      rect: {
        ...shape.rect,
        x: shape.rect.x + applied.x,
        y: shape.rect.y + applied.y,
      },
    }
  }
  if (shape.type === 'point') {
    return {
      ...shape,
      point: clampPoint({ x: shape.point.x + delta.x, y: shape.point.y + delta.y }, bounds),
    }
  }
  if (shape.type === 'polygon') {
    const applied = translationDelta(shape.polygon.points, delta, bounds)
    return {
      ...shape,
      polygon: {
        points: shape.polygon.points.map((point) => ({
          x: point.x + applied.x,
          y: point.y + applied.y,
        })),
      },
    }
  }

  const applied = translationDelta(shape.polyline.points, delta, bounds)
  return {
    ...shape,
    polyline: {
      points: shape.polyline.points.map((point) => ({
        x: point.x + applied.x,
        y: point.y + applied.y,
      })),
    },
  }
}

function resizeAxis(
  opposite: number,
  pointer: number,
  maximum: number
): { start: number; size: number } {
  const clampedPointer = Math.min(maximum, Math.max(0, pointer))
  let start = Math.min(opposite, clampedPointer)
  let size = Math.abs(opposite - clampedPointer)
  if (size < 1) {
    start = clampedPointer >= opposite ? opposite : opposite - 1
    start = Math.min(maximum - 1, Math.max(0, start))
    size = 1
  }
  return { start, size }
}

export function resizeRect(
  rect: Rect,
  handle: RectHandle,
  pointer: AnnotationPoint2D,
  bounds: ImageBounds
): Rect {
  const opposite = {
    x: handle === 'nw' || handle === 'sw' ? rect.x + rect.width : rect.x,
    y: handle === 'nw' || handle === 'ne' ? rect.y + rect.height : rect.y,
  }
  const horizontal = resizeAxis(opposite.x, pointer.x, bounds.width)
  const vertical = resizeAxis(opposite.y, pointer.y, bounds.height)
  return {
    x: horizontal.start,
    y: vertical.start,
    width: horizontal.size,
    height: vertical.size,
  }
}

export function moveShapeVertex(
  shape: ImageAnnotationShape,
  index: number,
  pointer: AnnotationPoint2D,
  bounds: ImageBounds
): ImageAnnotationShape {
  if (shape.type === 'polygon') {
    return {
      ...shape,
      polygon: {
        points: shape.polygon.points.map((point, pointIndex) =>
          pointIndex === index ? clampPoint(pointer, bounds) : point
        ),
      },
    }
  }
  if (shape.type === 'polyline') {
    return {
      ...shape,
      polyline: {
        points: shape.polyline.points.map((point, pointIndex) =>
          pointIndex === index ? clampPoint(pointer, bounds) : point
        ),
      },
    }
  }
  return shape
}

export function removeDuplicateTail(
  points: readonly AnnotationPoint2D[]
): readonly AnnotationPoint2D[] {
  if (points.length < 2) {
    return points
  }
  const last = points.at(-1)
  const previous = points.at(-2)
  if (last === undefined || previous === undefined) {
    return points
  }
  return last.x === previous.x && last.y === previous.y ? points.slice(0, -1) : points
}
