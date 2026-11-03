import { useEffect, useRef, type ReactElement } from 'react'

import type { ImageSceneData } from '@/entities/scene'

import {
  createFitTransform,
  panTransform,
  screenToWorld,
  zoomTransformAt,
  type ImageTransform,
  type Point2D,
} from '../lib/image-transform'

export interface ImageWorldPointerEvent {
  readonly point: Point2D
  readonly screenPoint: Point2D
  readonly button: number
  readonly pointerId: number
}

export interface ImageViewerProps {
  scene: ImageSceneData
  fileName: string
  renderOverlay?:
    ((context: CanvasRenderingContext2D, transform: ImageTransform) => void) | undefined
  overlayRevision?: number | undefined
  /**
   * CSS-курсор canvas в idle-режиме редактора. Строка — фиксированный курсор
   * (по активному инструменту); функция — hover-курсор по world-точке под
   * указателем (select-режим: move/resize/vertex по результату хит-теста).
   * Без пропа — прежнее поведение просмотрщика: `grab`. Панорама (средняя
   * кнопка или Space+drag) по-прежнему показывает `grab`/`grabbing`.
   */
  editorCursor?: string | ((point: Point2D) => string) | undefined
  onWorldPointerDown?: ((event: ImageWorldPointerEvent) => void) | undefined
  onWorldPointerMove?: ((event: ImageWorldPointerEvent) => void) | undefined
  onWorldPointerUp?: ((event: ImageWorldPointerEvent) => void) | undefined
  onWorldPointerCancel?: (() => void) | undefined
}

interface WorldPointerCallbacks {
  readonly onWorldPointerDown: ImageViewerProps['onWorldPointerDown']
  readonly onWorldPointerMove: ImageViewerProps['onWorldPointerMove']
  readonly onWorldPointerUp: ImageViewerProps['onWorldPointerUp']
  readonly onWorldPointerCancel: ImageViewerProps['onWorldPointerCancel']
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

export function ImageViewer({
  scene,
  fileName,
  renderOverlay,
  overlayRevision = 0,
  editorCursor,
  onWorldPointerDown,
  onWorldPointerMove,
  onWorldPointerUp,
  onWorldPointerCancel,
}: ImageViewerProps): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const renderOverlayRef = useRef(renderOverlay)
  const editorCursorRef = useRef(editorCursor)
  // Последняя world-точка под указателем: hover-курсор применяется и при
  // смене пропа/возврате из drag, не дожидаясь следующего pointermove.
  const lastWorldPointRef = useRef<Point2D | null>(null)
  const interactionRef = useRef<'pan' | 'editor' | null>(null)
  const callbacksRef = useRef<WorldPointerCallbacks>({
    onWorldPointerDown,
    onWorldPointerMove,
    onWorldPointerUp,
    onWorldPointerCancel,
  })
  const scheduleDrawRef = useRef<(() => void) | null>(null)

  // Резолв курсора по пропу: строка — как есть, функция — по world-точке
  // (null = указатель вне canvas: функциональный курсор даёт 'default',
  // строковый/отсутствующий — 'grab' для прежнего поведения просмотрщика).
  const resolveEditorCursor = (point: Point2D | null): string => {
    const cursor = editorCursorRef.current
    if (typeof cursor === 'function') {
      return point === null ? 'default' : cursor(point)
    }
    return cursor ?? 'grab'
  }

  useEffect(() => {
    renderOverlayRef.current = renderOverlay
    callbacksRef.current = {
      onWorldPointerDown,
      onWorldPointerMove,
      onWorldPointerUp,
      onWorldPointerCancel,
    }
  }, [
    renderOverlay,
    onWorldPointerDown,
    onWorldPointerMove,
    onWorldPointerUp,
    onWorldPointerCancel,
  ])

  // Курсор инструмента обновляется без пересоздания эффекта canvas:
  // применяем сразу, только если сейчас нет активного pan/drag.
  useEffect(() => {
    editorCursorRef.current = editorCursor
    if (interactionRef.current === null && canvasRef.current !== null) {
      canvasRef.current.style.cursor = resolveEditorCursor(lastWorldPointRef.current)
    }
  }, [editorCursor])

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) {
      return
    }
    const context = canvas.getContext('2d')
    if (context === null) {
      return
    }

    let viewportWidth = 0
    let viewportHeight = 0
    let transform: ImageTransform = { scale: 1, offsetX: 0, offsetY: 0 }
    let frameId: number | null = null
    let activePointerId: number | null = null
    let interaction: 'pan' | 'editor' | null = null
    let previousPointer = { x: 0, y: 0 }
    let spacePressed = false

    const applyIdleCursor = (): void => {
      // Зажатый пробел = режим панорамы: любой возврат в idle (pointerup,
      // pointerleave, blur) обязан держать 'grab', а не hover-курсор (ревью #178).
      canvas.style.cursor = spacePressed ? 'grab' : resolveEditorCursor(lastWorldPointRef.current)
    }

    const draw = (): void => {
      frameId = null
      const dpr = window.devicePixelRatio || 1
      const backingWidth = Math.round(viewportWidth * dpr)
      const backingHeight = Math.round(viewportHeight * dpr)
      if (canvas.width !== backingWidth) {
        canvas.width = backingWidth
      }
      if (canvas.height !== backingHeight) {
        canvas.height = backingHeight
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, viewportWidth, viewportHeight)
      context.translate(transform.offsetX, transform.offsetY)
      context.scale(transform.scale, transform.scale)
      context.imageSmoothingEnabled = true
      context.drawImage(scene.image, 0, 0, scene.width, scene.height)
      renderOverlayRef.current?.(context, transform)
    }

    const scheduleDraw = (): void => {
      frameId ??= requestAnimationFrame(draw)
    }
    scheduleDrawRef.current = scheduleDraw

    const resize = (): void => {
      const rect = canvas.getBoundingClientRect()
      const nextWidth = Math.max(rect.width, 1)
      const nextHeight = Math.max(rect.height, 1)
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.round(nextWidth * dpr)
      canvas.height = Math.round(nextHeight * dpr)
      const isInitialSize = viewportWidth === 0 || viewportHeight === 0
      viewportWidth = nextWidth
      viewportHeight = nextHeight
      if (isInitialSize) {
        transform = createFitTransform(scene.width, scene.height, viewportWidth, viewportHeight)
      }
      scheduleDraw()
    }

    const pointerEvent = (event: PointerEvent): ImageWorldPointerEvent => {
      const rect = canvas.getBoundingClientRect()
      const screenPoint = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      return {
        point: screenToWorld(transform, screenPoint),
        screenPoint,
        button: event.button,
        pointerId: event.pointerId,
      }
    }

    const releasePointer = (pointerId: number): void => {
      if (canvas.hasPointerCapture(pointerId)) {
        canvas.releasePointerCapture(pointerId)
      }
    }

    const handleWheel = (event: WheelEvent): void => {
      event.preventDefault()
      const rect = canvas.getBoundingClientRect()
      transform = zoomTransformAt(
        transform,
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
        Math.exp(-event.deltaY * 0.001)
      )
      scheduleDraw()
    }

    const handlePointerDown = (event: PointerEvent): void => {
      if (activePointerId !== null || (event.button !== 0 && event.button !== 1)) {
        return
      }
      event.preventDefault()
      activePointerId = event.pointerId
      interaction = event.button === 1 || spacePressed ? 'pan' : 'editor'
      interactionRef.current = interaction
      previousPointer = { x: event.clientX, y: event.clientY }
      lastWorldPointRef.current = pointerEvent(event).point
      canvas.setPointerCapture(event.pointerId)
      if (interaction === 'pan') {
        canvas.style.cursor = 'grabbing'
      } else {
        callbacksRef.current.onWorldPointerDown?.(pointerEvent(event))
      }
    }

    const handlePointerMove = (event: PointerEvent): void => {
      if (activePointerId !== event.pointerId) {
        // Hover без нажатой кнопки: hover-курсор по точке под указателем.
        // Зажатый пробел (панорама) и чужой активный drag не переопределяем.
        if (activePointerId === null && !spacePressed) {
          lastWorldPointRef.current = pointerEvent(event).point
          canvas.style.cursor = resolveEditorCursor(lastWorldPointRef.current)
        }
        return
      }
      if (interaction === 'pan') {
        transform = panTransform(
          transform,
          event.clientX - previousPointer.x,
          event.clientY - previousPointer.y
        )
        previousPointer = { x: event.clientX, y: event.clientY }
        scheduleDraw()
      } else {
        lastWorldPointRef.current = pointerEvent(event).point
        callbacksRef.current.onWorldPointerMove?.(pointerEvent(event))
      }
    }

    const handlePointerLeave = (): void => {
      // Указатель покинул canvas: hover-цель неактуальна, сбрасываем к базовому.
      lastWorldPointRef.current = null
      if (activePointerId === null) {
        applyIdleCursor()
      }
    }

    const handlePointerUp = (event: PointerEvent): void => {
      if (activePointerId !== event.pointerId) {
        return
      }
      if (interaction === 'editor') {
        callbacksRef.current.onWorldPointerUp?.(pointerEvent(event))
      }
      activePointerId = null
      interaction = null
      interactionRef.current = null
      releasePointer(event.pointerId)
      applyIdleCursor()
    }

    const handlePointerCancel = (event: PointerEvent): void => {
      if (activePointerId !== event.pointerId) {
        return
      }
      if (interaction === 'editor') {
        callbacksRef.current.onWorldPointerCancel?.()
      }
      activePointerId = null
      interaction = null
      interactionRef.current = null
      releasePointer(event.pointerId)
      applyIdleCursor()
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.code === 'Space' && !isTypingTarget(event.target)) {
        spacePressed = true
        if (activePointerId === null) {
          canvas.style.cursor = 'grab'
        }
      }
    }
    const handleKeyUp = (event: KeyboardEvent): void => {
      if (event.code === 'Space') {
        spacePressed = false
        if (activePointerId === null) {
          applyIdleCursor()
        }
      }
    }
    // Потеря фокуса окна (клик вне окна, переключение вкладки): keyup по пробелу
    // не придёт — иначе панорама «залипла» бы до следующего keydown/keyup.
    const handleWindowBlur = (): void => {
      spacePressed = false
      if (activePointerId === null) {
        applyIdleCursor()
      }
    }

    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(canvas)
    canvas.addEventListener('wheel', handleWheel, { passive: false })
    canvas.addEventListener('pointerdown', handlePointerDown)
    canvas.addEventListener('pointermove', handlePointerMove)
    canvas.addEventListener('pointerup', handlePointerUp)
    canvas.addEventListener('pointercancel', handlePointerCancel)
    canvas.addEventListener('pointerleave', handlePointerLeave)
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleWindowBlur)
    applyIdleCursor()
    resize()

    return (): void => {
      resizeObserver.disconnect()
      canvas.removeEventListener('wheel', handleWheel)
      canvas.removeEventListener('pointerdown', handlePointerDown)
      canvas.removeEventListener('pointermove', handlePointerMove)
      canvas.removeEventListener('pointerup', handlePointerUp)
      canvas.removeEventListener('pointercancel', handlePointerCancel)
      canvas.removeEventListener('pointerleave', handlePointerLeave)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
      window.removeEventListener('blur', handleWindowBlur)
      if (activePointerId !== null) {
        releasePointer(activePointerId)
      }
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
      }
      // Сцена сменилась: drag прерван, новый запуск эффекта начнёт с чистого листа.
      interactionRef.current = null
      lastWorldPointRef.current = null
      scheduleDrawRef.current = null
    }
  }, [scene])

  useEffect(() => {
    scheduleDrawRef.current?.()
  }, [overlayRevision, renderOverlay])

  return (
    <div className="relative h-full min-h-[320px] w-full overflow-hidden bg-base">
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none"
        role="img"
        aria-label={`Сцена ${fileName}`}
      />
    </div>
  )
}
