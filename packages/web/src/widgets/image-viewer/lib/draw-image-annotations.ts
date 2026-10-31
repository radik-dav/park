import type { AnnotationClassDefinition, AnnotationPoint2D } from '@/entities/annotation'
import type { ImageAnnotation } from '@/entities/annotation/model/image-annotation'

import type { ImageTransform } from './image-transform'
import type { ImageDraft } from '../model/use-image-annotation-store'

const FALLBACK_COLOR = '#3b82f6'

export interface DrawImageAnnotationsOptions {
  readonly objects: readonly ImageAnnotation[]
  readonly draft: ImageDraft | null
  readonly selectedId: string | null
  readonly classes: readonly AnnotationClassDefinition[]
  readonly transform: ImageTransform
}

function strokePoints(
  context: CanvasRenderingContext2D,
  points: readonly AnnotationPoint2D[],
  close: boolean
): void {
  const first = points[0]
  if (first === undefined) {
    return
  }
  context.beginPath()
  context.moveTo(first.x, first.y)
  for (const point of points.slice(1)) {
    context.lineTo(point.x, point.y)
  }
  if (close) {
    context.closePath()
  }
  context.stroke()
}

function drawHandle(
  context: CanvasRenderingContext2D,
  point: AnnotationPoint2D,
  radius: number
): void {
  context.beginPath()
  context.arc(point.x, point.y, radius, 0, Math.PI * 2)
  context.fill()
  context.stroke()
}

function drawSelection(
  context: CanvasRenderingContext2D,
  object: ImageAnnotation,
  radius: number
): void {
  const { shape } = object
  if (shape.type === 'rect') {
    const { x, y, width, height } = shape.rect
    drawHandle(context, { x, y }, radius)
    drawHandle(context, { x: x + width, y }, radius)
    drawHandle(context, { x, y: y + height }, radius)
    drawHandle(context, { x: x + width, y: y + height }, radius)
    return
  }
  if (shape.type === 'polygon') {
    for (const point of shape.polygon.points) {
      drawHandle(context, point, radius)
    }
    return
  }
  if (shape.type === 'polyline') {
    for (const point of shape.polyline.points) {
      drawHandle(context, point, radius)
    }
  }
}

export function drawImageAnnotations(
  context: CanvasRenderingContext2D,
  { objects, draft, selectedId, classes, transform }: DrawImageAnnotationsOptions
): void {
  const colors = new Map(classes.map((definition) => [definition.id, definition.color]))
  const lineWidth = 1.5 / transform.scale
  const handleRadius = 4 / transform.scale

  context.save()
  context.lineWidth = lineWidth
  context.lineJoin = 'round'
  context.lineCap = 'round'

  for (const object of objects) {
    const color = colors.get(object.classId) ?? FALLBACK_COLOR
    context.strokeStyle = color
    context.fillStyle = color
    context.setLineDash([])
    const { shape } = object
    if (shape.type === 'rect') {
      const { x, y, width, height } = shape.rect
      context.strokeRect(x, y, width, height)
    } else if (shape.type === 'point') {
      context.beginPath()
      context.arc(shape.point.x, shape.point.y, handleRadius, 0, Math.PI * 2)
      context.fill()
      context.stroke()
    } else if (shape.type === 'polygon') {
      strokePoints(context, shape.polygon.points, true)
    } else {
      strokePoints(context, shape.polyline.points, false)
    }

    if (object.id === selectedId) {
      context.fillStyle = '#ffffff'
      drawSelection(context, object, handleRadius)
      context.fillStyle = color
    }
  }

  if (draft !== null) {
    context.strokeStyle = FALLBACK_COLOR
    context.setLineDash([6 / transform.scale, 4 / transform.scale])
    if (draft.type === 'rect') {
      context.strokeRect(
        Math.min(draft.start.x, draft.current.x),
        Math.min(draft.start.y, draft.current.y),
        Math.abs(draft.current.x - draft.start.x),
        Math.abs(draft.current.y - draft.start.y)
      )
    } else {
      strokePoints(context, draft.points, draft.type === 'polygon')
    }
  }

  context.restore()
}
