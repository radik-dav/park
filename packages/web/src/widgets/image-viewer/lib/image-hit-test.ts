import type { AnnotationPoint2D, RectAnnotationShape } from '@/entities/annotation'
import type { ImageAnnotationShape } from '@/entities/annotation/model/image-annotation'

import type { RectHandle } from './image-geometry'

export type ImageHit = 'body' | null

function near(a: AnnotationPoint2D, b: AnnotationPoint2D, tolerance: number): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= tolerance
}

export function hitTestRectHandle(
  rect: RectAnnotationShape['rect'],
  point: AnnotationPoint2D,
  tolerance: number
): RectHandle | null {
  const handles: readonly (readonly [RectHandle, AnnotationPoint2D])[] = [
    ['nw', { x: rect.x, y: rect.y }],
    ['ne', { x: rect.x + rect.width, y: rect.y }],
    ['sw', { x: rect.x, y: rect.y + rect.height }],
    ['se', { x: rect.x + rect.width, y: rect.y + rect.height }],
  ]
  return handles.find(([, handlePoint]) => near(handlePoint, point, tolerance))?.[0] ?? null
}

export function hitTestVertex(
  shape: ImageAnnotationShape,
  point: AnnotationPoint2D,
  tolerance: number
): number | null {
  if (shape.type !== 'polygon' && shape.type !== 'polyline') {
    return null
  }
  const points = shape.type === 'polygon' ? shape.polygon.points : shape.polyline.points
  const index = points.findIndex((vertex) => near(vertex, point, tolerance))
  return index < 0 ? null : index
}

function distanceToSegment(
  point: AnnotationPoint2D,
  a: AnnotationPoint2D,
  b: AnnotationPoint2D
): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSquared = dx * dx + dy * dy
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared))
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy)
}

function insidePolygon(point: AnnotationPoint2D, points: readonly AnnotationPoint2D[]): boolean {
  let inside = false
  for (
    let index = 0, previous = points.length - 1;
    index < points.length;
    previous = index, index += 1
  ) {
    const a = points[index]
    const b = points[previous]
    if (a === undefined || b === undefined) {
      continue
    }
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside
    }
  }
  return inside
}

function nearSegments(
  points: readonly AnnotationPoint2D[],
  point: AnnotationPoint2D,
  tolerance: number,
  closed: boolean
): boolean {
  const segmentCount = closed ? points.length : points.length - 1
  for (let index = 0; index < segmentCount; index += 1) {
    const a = points[index]
    const b = points[(index + 1) % points.length]
    if (a !== undefined && b !== undefined && distanceToSegment(point, a, b) <= tolerance) {
      return true
    }
  }
  return false
}

export function hitTestShape(
  shape: ImageAnnotationShape,
  point: AnnotationPoint2D,
  tolerance: number
): ImageHit {
  if (shape.type === 'point') {
    return near(shape.point, point, tolerance) ? 'body' : null
  }
  if (shape.type === 'rect') {
    const rect = shape.rect
    return point.x >= rect.x &&
      point.x <= rect.x + rect.width &&
      point.y >= rect.y &&
      point.y <= rect.y + rect.height
      ? 'body'
      : null
  }
  if (shape.type === 'polygon') {
    return insidePolygon(point, shape.polygon.points) ||
      nearSegments(shape.polygon.points, point, tolerance, true)
      ? 'body'
      : null
  }
  return nearSegments(shape.polyline.points, point, tolerance, false) ? 'body' : null
}
