import type { AnnotationPoint2D } from '@/entities/annotation'
import type { ImageAnnotation } from '@/entities/annotation/model/image-annotation'

import type { RectHandle } from './image-geometry'
import { hitTestRectHandle, hitTestShape, hitTestVertex } from './image-hit-test'

export type EditorHoverTarget =
  | { readonly kind: 'handle'; readonly id: string; readonly handle: RectHandle }
  | { readonly kind: 'vertex'; readonly id: string; readonly index: number }
  | { readonly kind: 'body'; readonly id: string }

/**
 * «Что под курсором» в select-режиме: общий хелпер для hover и pointerdown
 * (issue #169) — порядок приоритетов один, расхождений быть не должно:
 * handle выбранного rect → вершина выбранной фигуры → тело (сверху вниз).
 */
export function hitTestEditorTarget(
  objects: readonly ImageAnnotation[],
  selectedId: string | null,
  point: AnnotationPoint2D,
  tolerance: number
): EditorHoverTarget | null {
  const selected = objects.find((object) => object.id === selectedId)
  if (selected?.shape.type === 'rect') {
    const handle = hitTestRectHandle(selected.shape.rect, point, tolerance)
    if (handle !== null) {
      return { kind: 'handle', id: selected.id, handle }
    }
  }
  if (selected !== undefined) {
    const index = hitTestVertex(selected.shape, point, tolerance)
    if (index !== null) {
      return { kind: 'vertex', id: selected.id, index }
    }
  }
  for (let index = objects.length - 1; index >= 0; index -= 1) {
    const object = objects[index]
    if (object !== undefined && hitTestShape(object.shape, point, tolerance) === 'body') {
      return { kind: 'body', id: object.id }
    }
  }
  return null
}

/**
 * CSS-курсор по hover-цели. null — промах: курсор остаётся дефолтным
 * инструмента (ADR-027: различаем перемещение, resize и vertex handle).
 */
export function cursorForHoverTarget(target: EditorHoverTarget | null): string | null {
  if (target === null) {
    return null
  }
  if (target.kind === 'handle') {
    return target.handle === 'nw' || target.handle === 'se' ? 'nwse-resize' : 'nesw-resize'
  }
  return 'move'
}
