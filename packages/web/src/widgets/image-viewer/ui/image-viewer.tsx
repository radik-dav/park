import { useEffect, useRef, type ReactElement } from 'react'

import type { ImageSceneData } from '@/entities/scene'

import {
  createFitTransform,
  panTransform,
  zoomTransformAt,
  type ImageTransform,
} from '../lib/image-transform'

export interface ImageViewerProps {
  scene: ImageSceneData
  fileName: string
  /** Шов для слоя форм #121: callback рисуется поверх изображения в world-координатах. */
  renderOverlay?:
    ((context: CanvasRenderingContext2D, transform: ImageTransform) => void) | undefined
}

export function ImageViewer({ scene, fileName, renderOverlay }: ImageViewerProps): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null)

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
    let dragPointerId: number | null = null
    let previousPointer = { x: 0, y: 0 }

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
      renderOverlay?.(context, transform)
    }

    const scheduleDraw = (): void => {
      frameId ??= requestAnimationFrame(draw)
    }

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
      if (event.button !== 0) {
        return
      }
      dragPointerId = event.pointerId
      previousPointer = { x: event.clientX, y: event.clientY }
      canvas.setPointerCapture(event.pointerId)
      canvas.style.cursor = 'grabbing'
    }

    const handlePointerMove = (event: PointerEvent): void => {
      if (dragPointerId !== event.pointerId) {
        return
      }
      transform = panTransform(
        transform,
        event.clientX - previousPointer.x,
        event.clientY - previousPointer.y
      )
      previousPointer = { x: event.clientX, y: event.clientY }
      scheduleDraw()
    }

    const handlePointerUp = (event: PointerEvent): void => {
      if (dragPointerId !== event.pointerId) {
        return
      }
      dragPointerId = null
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId)
      }
      canvas.style.cursor = 'grab'
    }

    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(canvas)
    canvas.addEventListener('wheel', handleWheel, { passive: false })
    canvas.addEventListener('pointerdown', handlePointerDown)
    canvas.addEventListener('pointermove', handlePointerMove)
    canvas.addEventListener('pointerup', handlePointerUp)
    canvas.addEventListener('pointercancel', handlePointerUp)
    canvas.style.cursor = 'grab'
    resize()

    return (): void => {
      resizeObserver.disconnect()
      canvas.removeEventListener('wheel', handleWheel)
      canvas.removeEventListener('pointerdown', handlePointerDown)
      canvas.removeEventListener('pointermove', handlePointerMove)
      canvas.removeEventListener('pointerup', handlePointerUp)
      canvas.removeEventListener('pointercancel', handlePointerUp)
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
      }
    }
  }, [scene, renderOverlay])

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
