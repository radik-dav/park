import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'

import type { AnnotationPoint2D, RectAnnotationShape } from '@/entities/annotation'
import type {
  ImageAnnotationShape,
  ImageAnnotationTool,
} from '@/entities/annotation/model/image-annotation'
import type { ImageSceneData } from '@/entities/scene'
import { useAnnotationClassesStore } from '@/features/annotation-classes'

import { cursorForHoverTarget, hitTestEditorTarget } from '../lib/editor-hover'
import { drawImageAnnotations } from '../lib/draw-image-annotations'
import {
  clampPoint,
  moveShapeVertex,
  resizeRect,
  translateShape,
  type ImageBounds,
  type RectHandle,
} from '../lib/image-geometry'
import type { ImageTransform } from '../lib/image-transform'
import { useImageAnnotationStore } from '../model/use-image-annotation-store'
import { ImageEditorToolbar } from './image-editor-toolbar'
import { ImageViewer, type ImageWorldPointerEvent } from './image-viewer'

export interface ImageEditorProps {
  readonly scene: ImageSceneData
  readonly fileName: string
}

type Interaction =
  | { readonly type: 'create-rect'; readonly pointerId: number }
  | {
      readonly type: 'move'
      readonly pointerId: number
      readonly id: string
      readonly origin: ImageAnnotationShape
      readonly start: AnnotationPoint2D
    }
  | {
      readonly type: 'resize'
      readonly pointerId: number
      readonly id: string
      readonly origin: RectAnnotationShape['rect']
      readonly handle: RectHandle
    }
  | {
      readonly type: 'vertex'
      readonly pointerId: number
      readonly id: string
      readonly origin: ImageAnnotationShape
      readonly index: number
    }

interface ShapePreview {
  readonly id: string
  readonly shape: ImageAnnotationShape
}

/** Курсор canvas по активному инструменту (ADR-027: создание/выбор/pan различимы). */
const TOOL_CURSORS: Readonly<Record<ImageAnnotationTool, string>> = {
  select: 'default',
  rect: 'crosshair',
  polygon: 'crosshair',
  polyline: 'crosshair',
  point: 'cell',
}

/**
 * Hover-курсор select-режима (issue #169): move над фигурой, resize над
 * handle выбранного rect, move над вершиной; промах — 'default' инструмента.
 * Опирается на тот же хит-тест, что и pointerdown (hitTestEditorTarget).
 */
function hoverCursorAtPoint(point: AnnotationPoint2D, bounds: ImageBounds, scale: number): string {
  const state = useImageAnnotationStore.getState()
  if (state.tool !== 'select') {
    return TOOL_CURSORS[state.tool]
  }
  const target = hitTestEditorTarget(
    state.objects,
    state.selectedId,
    clampPoint(point, bounds),
    8 / scale
  )
  return cursorForHoverTarget(target) ?? 'default'
}

function interactionShape(
  interaction: Exclude<Interaction, { readonly type: 'create-rect' }>,
  point: AnnotationPoint2D,
  bounds: ImageBounds
): ImageAnnotationShape {
  if (interaction.type === 'move') {
    return translateShape(
      interaction.origin,
      { x: point.x - interaction.start.x, y: point.y - interaction.start.y },
      bounds
    )
  }
  if (interaction.type === 'resize') {
    return {
      type: 'rect',
      rect: resizeRect(interaction.origin, interaction.handle, point, bounds),
    }
  }
  return moveShapeVertex(interaction.origin, interaction.index, point, bounds)
}

export function ImageEditor({ scene, fileName }: ImageEditorProps): ReactElement {
  const classes = useAnnotationClassesStore((state) => state.classes)
  const tool = useImageAnnotationStore((state) => state.tool)
  const activeClassId = useImageAnnotationStore((state) => state.activeClassId)
  const revision = useImageAnnotationStore((state) => state.revision)
  const setTool = useImageAnnotationStore((state) => state.setTool)
  const interactionRef = useRef<Interaction | null>(null)
  const transformRef = useRef<ImageTransform>({ scale: 1, offsetX: 0, offsetY: 0 })
  const [preview, setPreview] = useState<ShapePreview | null>(null)
  const bounds = useMemo(() => ({ width: scene.width, height: scene.height }), [scene])
  const canCreate = activeClassId !== null && classes.some((item) => item.id === activeClassId)

  const handlePointerDown = useCallback(
    (event: ImageWorldPointerEvent): void => {
      const state = useImageAnnotationStore.getState()
      const point = clampPoint(event.point, bounds)
      if (state.tool === 'rect') {
        if (!canCreate) {
          return
        }
        interactionRef.current = { type: 'create-rect', pointerId: event.pointerId }
        state.setDraft({ type: 'rect', start: point, current: point })
        return
      }
      if (state.tool === 'polygon' || state.tool === 'polyline') {
        if (!canCreate) {
          return
        }
        const previous = state.draft?.type === state.tool ? state.draft.points : []
        state.setDraft({ type: state.tool, points: [...previous, point] })
        return
      }
      if (state.tool === 'point') {
        if (state.activeClassId !== null && canCreate) {
          state.addObject({ classId: state.activeClassId, shape: { type: 'point', point } })
        }
        return
      }

      const tolerance = 8 / transformRef.current.scale
      // Общий с hover хит-тест (issue #169): handle/vertex у выбранного, затем
      // тело сверху вниз — порядок приоритетов один, расхождений не будет.
      const target = hitTestEditorTarget(state.objects, state.selectedId, point, tolerance)
      if (target !== null) {
        const object = state.objects.find((item) => item.id === target.id)
        if (object !== undefined) {
          state.selectObject(object.id)
          if (target.kind === 'handle' && object.shape.type === 'rect') {
            interactionRef.current = {
              type: 'resize',
              pointerId: event.pointerId,
              id: object.id,
              origin: object.shape.rect,
              handle: target.handle,
            }
            return
          }
          if (target.kind === 'vertex') {
            interactionRef.current = {
              type: 'vertex',
              pointerId: event.pointerId,
              id: object.id,
              origin: object.shape,
              index: target.index,
            }
            return
          }
          interactionRef.current = {
            type: 'move',
            pointerId: event.pointerId,
            id: object.id,
            origin: object.shape,
            start: point,
          }
        }
        return
      }
      state.selectObject(null)
    },
    [bounds, canCreate]
  )

  const handlePointerMove = useCallback(
    (event: ImageWorldPointerEvent): void => {
      const interaction = interactionRef.current
      if (interaction?.pointerId !== event.pointerId) {
        return
      }
      const point = clampPoint(event.point, bounds)
      if (interaction.type === 'create-rect') {
        const draft = useImageAnnotationStore.getState().draft
        if (draft?.type === 'rect') {
          useImageAnnotationStore.getState().setDraft({ ...draft, current: point })
        }
        return
      }
      setPreview({ id: interaction.id, shape: interactionShape(interaction, point, bounds) })
    },
    [bounds]
  )
  const handlePointerUp = useCallback(
    (event: ImageWorldPointerEvent): void => {
      const interaction = interactionRef.current
      if (interaction?.pointerId !== event.pointerId) {
        return
      }
      interactionRef.current = null
      const point = clampPoint(event.point, bounds)
      if (interaction.type === 'create-rect') {
        const state = useImageAnnotationStore.getState()
        const draft = state.draft
        if (draft?.type === 'rect') {
          state.setDraft({ ...draft, current: point })
          state.completeDraft(bounds)
        }
        return
      }
      const shape = interactionShape(interaction, point, bounds)
      setPreview(null)
      useImageAnnotationStore.getState().commitShape(interaction.id, shape)
    },
    [bounds]
  )

  const handlePointerCancel = useCallback((): void => {
    if (interactionRef.current?.type === 'create-rect') {
      useImageAnnotationStore.getState().cancelDraft()
    }
    interactionRef.current = null
    setPreview(null)
  }, [])

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || interactionRef.current === null) {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      handlePointerCancel()
    }
    // Capture-фаза: Escape во время drag обязан дойти до редактора раньше
    // глобальных хоткеев (снятие выделения в use-annotation-keyboard-shortcuts),
    // иначе drag отменится, а selection сбросится.
    window.addEventListener('keydown', handleEscape, { capture: true })
    return () => {
      window.removeEventListener('keydown', handleEscape, { capture: true })
    }
  }, [handlePointerCancel])

  const handleDoubleClick = useCallback((): void => {
    const state = useImageAnnotationStore.getState()
    if (state.draft?.type === 'polygon' || state.draft?.type === 'polyline') {
      state.completeDraft(bounds)
    }
  }, [bounds])

  // revision в deps: проп editorCursor пересоздаётся при любом изменении
  // объектов/выделения, и viewer применяет его по сохранённой точке — так
  // undo/Delete/клик в сайдбаре под неподвижным курсором обновляют курсор
  // без ожидания pointermove (issue #179).
  const hoverCursor = useCallback(
    (point: AnnotationPoint2D): string =>
      hoverCursorAtPoint(point, bounds, transformRef.current.scale),
    [bounds, revision]
  )

  const renderOverlay = useCallback(
    (context: CanvasRenderingContext2D, transform: ImageTransform): void => {
      transformRef.current = transform
      const state = useImageAnnotationStore.getState()
      drawImageAnnotations(context, {
        objects: state.objects.map((object) =>
          object.id === preview?.id ? { ...object, shape: preview.shape } : object
        ),
        draft: state.draft,
        selectedId: state.selectedId,
        classes,
        transform,
      })
    },
    [classes, preview]
  )

  return (
    <div className="relative h-full min-h-[320px] w-full" onDoubleClick={handleDoubleClick}>
      <ImageViewer
        scene={scene}
        fileName={fileName}
        renderOverlay={renderOverlay}
        overlayRevision={revision}
        editorCursor={tool === 'select' ? hoverCursor : TOOL_CURSORS[tool]}
        onWorldPointerDown={handlePointerDown}
        onWorldPointerMove={handlePointerMove}
        onWorldPointerUp={handlePointerUp}
        onWorldPointerCancel={handlePointerCancel}
      />
      <ImageEditorToolbar tool={tool} canCreate={canCreate} onToolChange={setTool} />
    </div>
  )
}
