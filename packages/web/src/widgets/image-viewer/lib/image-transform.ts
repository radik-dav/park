export interface Point2D {
  readonly x: number
  readonly y: number
}

export interface ImageTransform {
  readonly scale: number
  readonly offsetX: number
  readonly offsetY: number
}

const MIN_SCALE = 0.01
const MAX_SCALE = 100

function clampImageScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
}

export function createFitTransform(
  imageWidth: number,
  imageHeight: number,
  viewportWidth: number,
  viewportHeight: number
): ImageTransform {
  if (imageWidth <= 0 || imageHeight <= 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return { scale: 1, offsetX: 0, offsetY: 0 }
  }

  const scale = clampImageScale(Math.min(viewportWidth / imageWidth, viewportHeight / imageHeight))
  return {
    scale,
    offsetX: (viewportWidth - imageWidth * scale) / 2,
    offsetY: (viewportHeight - imageHeight * scale) / 2,
  }
}

export function worldToScreen(transform: ImageTransform, point: Point2D): Point2D {
  return {
    x: point.x * transform.scale + transform.offsetX,
    y: point.y * transform.scale + transform.offsetY,
  }
}

export function screenToWorld(transform: ImageTransform, point: Point2D): Point2D {
  return {
    x: (point.x - transform.offsetX) / transform.scale,
    y: (point.y - transform.offsetY) / transform.scale,
  }
}

export function zoomTransformAt(
  transform: ImageTransform,
  cursor: Point2D,
  scaleFactor: number
): ImageTransform {
  const world = screenToWorld(transform, cursor)
  const scale = clampImageScale(transform.scale * scaleFactor)
  return {
    scale,
    offsetX: cursor.x - world.x * scale,
    offsetY: cursor.y - world.y * scale,
  }
}

export function panTransform(
  transform: ImageTransform,
  deltaX: number,
  deltaY: number
): ImageTransform {
  return {
    ...transform,
    offsetX: transform.offsetX + deltaX,
    offsetY: transform.offsetY + deltaY,
  }
}
