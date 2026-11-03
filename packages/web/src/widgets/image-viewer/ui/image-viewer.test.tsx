import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ImageSceneData } from '@/entities/scene'

import { ImageViewer } from './image-viewer'

function createScene(close = vi.fn()): ImageSceneData {
  return {
    kind: 'image',
    image: { width: 20, height: 10, close },
    width: 20,
    height: 10,
  }
}

describe('ImageViewer', () => {
  const animationFrames: FrameRequestCallback[] = []
  let dpr = 1

  beforeEach(() => {
    dpr = 1
    vi.spyOn(window, 'devicePixelRatio', 'get').mockImplementation(() => dpr)
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 200,
      bottom: 100,
      width: 200,
      height: 100,
      toJSON: () => ({}),
    })
    const context = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      drawImage: vi.fn(),
      imageSmoothingEnabled: true,
    } as unknown as CanvasRenderingContext2D
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        animationFrames.push(callback)
        return animationFrames.length
      })
    )
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn()
        disconnect = vi.fn()
      }
    )
  })

  afterEach(() => {
    animationFrames.length = 0
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('обновляет backing store при смене DPR без resize', () => {
    render(<ImageViewer scene={createScene()} fileName="photo.png" />)
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })
    animationFrames.shift()?.(0)
    expect(canvas.width).toBe(200)
    expect(canvas.height).toBe(100)

    dpr = 2
    fireEvent.wheel(canvas, { deltaY: -10, clientX: 100, clientY: 50 })
    animationFrames.shift()?.(0)

    expect(canvas.width).toBe(400)
    expect(canvas.height).toBe(200)
  })

  it('не закрывает bitmap при повторном рендере overlay', () => {
    const close = vi.fn()
    const scene = createScene(close)
    const { rerender } = render(
      <ImageViewer scene={scene} fileName="photo.png" renderOverlay={() => undefined} />
    )

    rerender(<ImageViewer scene={scene} fileName="photo.png" renderOverlay={() => undefined} />)

    expect(close).not.toHaveBeenCalled()
  })

  it('перерисовывает overlay без сброса pan и zoom', () => {
    const scene = createScene()
    const renderOverlay = vi.fn()
    const { rerender } = render(
      <ImageViewer
        scene={scene}
        fileName="photo.png"
        renderOverlay={renderOverlay}
        overlayRevision={0}
      />
    )
    animationFrames.shift()?.(0)
    fireEvent.wheel(screen.getByRole('img'), { deltaY: -10, clientX: 100, clientY: 50 })
    animationFrames.shift()?.(0)
    const zoomedTransform: unknown = renderOverlay.mock.calls.at(-1)?.[1]

    rerender(
      <ImageViewer
        scene={scene}
        fileName="photo.png"
        renderOverlay={renderOverlay}
        overlayRevision={1}
      />
    )
    animationFrames.shift()?.(0)

    expect(renderOverlay.mock.calls.at(-1)?.[1]).toEqual(zoomedTransform)
    expect(renderOverlay).toHaveBeenCalledTimes(3)
  })

  it('передаёт редактору world-координаты обычного left pointer', () => {
    const onWorldPointerDown = vi.fn()
    render(
      <ImageViewer
        scene={createScene()}
        fileName="photo.png"
        onWorldPointerDown={onWorldPointerDown}
      />
    )
    animationFrames.shift()?.(0)
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })
    canvas.setPointerCapture = vi.fn()
    canvas.hasPointerCapture = vi.fn().mockReturnValue(false)

    fireEvent.pointerDown(canvas, { pointerId: 7, button: 0, clientX: 100, clientY: 50 })

    expect(onWorldPointerDown).toHaveBeenCalledWith({
      point: { x: 10, y: 5 },
      screenPoint: { x: 100, y: 50 },
      button: 0,
      pointerId: 7,
    })
  })

  it('без editorCursor держит курсор просмотрщика grab', () => {
    render(<ImageViewer scene={createScene()} fileName="photo.png" />)
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })
    expect(canvas.style.cursor).toBe('grab')
  })

  it('применяет editorCursor и обновляет его без remount', () => {
    const scene = createScene()
    const { rerender } = render(
      <ImageViewer scene={scene} fileName="photo.png" editorCursor="crosshair" />
    )
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })
    expect(canvas.style.cursor).toBe('crosshair')

    rerender(<ImageViewer scene={scene} fileName="photo.png" editorCursor="default" />)

    expect(canvas.style.cursor).toBe('default')
  })

  function mockPointerCapture(canvas: HTMLCanvasElement): void {
    canvas.setPointerCapture = vi.fn()
    canvas.hasPointerCapture = vi.fn().mockReturnValue(false)
    canvas.releasePointerCapture = vi.fn()
  }

  it('не дёргает курсор при смене editorCursor во время drag (гард interactionRef)', () => {
    const scene = createScene()
    const { rerender } = render(
      <ImageViewer scene={scene} fileName="photo.png" editorCursor="crosshair" />
    )
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })
    mockPointerCapture(canvas)

    fireEvent.pointerDown(canvas, { pointerId: 11, button: 0, clientX: 50, clientY: 50 })
    rerender(<ImageViewer scene={scene} fileName="photo.png" editorCursor="cell" />)
    expect(canvas.style.cursor).toBe('crosshair')

    fireEvent.pointerUp(canvas, { pointerId: 11, button: 0, clientX: 60, clientY: 60 })
    expect(canvas.style.cursor).toBe('cell')
  })

  it('pan средней кнопкой: grabbing; пробел во время pan не меняет курсор', () => {
    const scene = createScene()
    render(<ImageViewer scene={scene} fileName="photo.png" editorCursor="crosshair" />)
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })
    mockPointerCapture(canvas)

    fireEvent.pointerDown(canvas, { pointerId: 12, button: 1, clientX: 50, clientY: 50 })
    expect(canvas.style.cursor).toBe('grabbing')

    // Пробел во время active pan: гард activePointerId !== null, курсор не трогаем.
    fireEvent.keyDown(window, { code: 'Space' })
    expect(canvas.style.cursor).toBe('grabbing')
    fireEvent.keyUp(window, { code: 'Space' })
    expect(canvas.style.cursor).toBe('grabbing')

    fireEvent.pointerUp(canvas, { pointerId: 12, button: 1, clientX: 70, clientY: 60 })
    expect(canvas.style.cursor).toBe('crosshair')
  })

  it('pointercancel во время pan возвращает курсор инструмента', () => {
    const scene = createScene()
    render(<ImageViewer scene={scene} fileName="photo.png" editorCursor="crosshair" />)
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })
    mockPointerCapture(canvas)

    fireEvent.pointerDown(canvas, { pointerId: 13, button: 1, clientX: 50, clientY: 50 })
    expect(canvas.style.cursor).toBe('grabbing')

    fireEvent.pointerCancel(canvas, { pointerId: 13 })
    expect(canvas.style.cursor).toBe('crosshair')
  })

  it('hover с функциональным editorCursor; pointerleave сбрасывает к базовому', () => {
    const editorCursor = vi.fn((point: { x: number; y: number }): string =>
      point.x > 10 ? 'move' : 'default'
    )
    render(<ImageViewer scene={createScene()} fileName="photo.png" editorCursor={editorCursor} />)
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })

    // Начальный курсор: указатель ещё не входил — функция не вызывалась.
    expect(canvas.style.cursor).toBe('default')
    expect(editorCursor).not.toHaveBeenCalled()

    fireEvent.pointerMove(canvas, { pointerId: 21, clientX: 150, clientY: 50 })
    expect(canvas.style.cursor).toBe('move')

    // Уход указателя: hover-цель неактуальна — сброс к базовому курсору.
    fireEvent.pointerLeave(canvas)
    expect(canvas.style.cursor).toBe('default')

    fireEvent.pointerMove(canvas, { pointerId: 21, clientX: 50, clientY: 50 })
    expect(canvas.style.cursor).toBe('default')
  })

  it('зажатый пробел: hover и pointerleave держат grab, pointerup pan — тоже grab', () => {
    render(<ImageViewer scene={createScene()} fileName="photo.png" editorCursor="crosshair" />)
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })
    mockPointerCapture(canvas)

    fireEvent.keyDown(window, { code: 'Space' })
    expect(canvas.style.cursor).toBe('grab')

    // Hover пропускается (spacePressed), pointerleave не должен сбрасывать в editorCursor.
    fireEvent.pointerMove(canvas, { pointerId: 22, clientX: 150, clientY: 50 })
    expect(canvas.style.cursor).toBe('grab')
    fireEvent.pointerLeave(canvas)
    expect(canvas.style.cursor).toBe('grab')

    // Pan со зажатым пробелом: после pointerup курсор остаётся 'grab'.
    fireEvent.pointerDown(canvas, { pointerId: 22, button: 0, clientX: 50, clientY: 50 })
    expect(canvas.style.cursor).toBe('grabbing')
    fireEvent.pointerUp(canvas, { pointerId: 22, button: 0, clientX: 70, clientY: 60 })
    expect(canvas.style.cursor).toBe('grab')

    fireEvent.keyUp(window, { code: 'Space' })
    expect(canvas.style.cursor).toBe('crosshair')
  })

  it('hover второго указателя во время активного drag не переопределяет курсор', () => {
    render(<ImageViewer scene={createScene()} fileName="photo.png" editorCursor="crosshair" />)
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })
    mockPointerCapture(canvas)

    fireEvent.pointerDown(canvas, { pointerId: 23, button: 0, clientX: 50, clientY: 50 })
    expect(canvas.style.cursor).toBe('crosshair')

    // Второй указатель без нажатия: гард activePointerId !== null — курсор не трогаем.
    fireEvent.pointerMove(canvas, { pointerId: 24, clientX: 150, clientY: 50 })
    expect(canvas.style.cursor).toBe('crosshair')
  })

  it('pointerleave во время drag сбрасывает hover-точку: после pointerup — базовый курсор', () => {
    const editorCursor = vi.fn((point: { x: number; y: number }): string =>
      point.x > 10 ? 'move' : 'default'
    )
    render(<ImageViewer scene={createScene()} fileName="photo.png" editorCursor={editorCursor} />)
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })
    mockPointerCapture(canvas)

    fireEvent.pointerDown(canvas, { pointerId: 25, button: 0, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(canvas, { pointerId: 25, clientX: 150, clientY: 50 })
    // Указатель покинул canvas посреди drag (в jsdom capture не подавляет leave).
    fireEvent.pointerLeave(canvas)
    fireEvent.pointerUp(canvas, { pointerId: 25, button: 0, clientX: 160, clientY: 50 })

    // Hover-точка сброшена: функция не вызывается, курсор — базовый 'default'.
    expect(canvas.style.cursor).toBe('default')
    expect(editorCursor).not.toHaveBeenCalled()

    // Контроль: без leave курсор был бы 'move' по точке отпускания.
    fireEvent.pointerDown(canvas, { pointerId: 25, button: 0, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(canvas, { pointerId: 25, clientX: 150, clientY: 50 })
    fireEvent.pointerUp(canvas, { pointerId: 25, button: 0, clientX: 150, clientY: 50 })
    expect(canvas.style.cursor).toBe('move')
  })

  it('смена сцены сбрасывает hover-точку: курсор новой сцены без протухшего hover', () => {
    const editorCursor = vi.fn((point: { x: number; y: number }): string =>
      point.x > 10 ? 'move' : 'default'
    )
    const { rerender } = render(
      <ImageViewer scene={createScene()} fileName="photo.png" editorCursor={editorCursor} />
    )
    const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена photo.png' })

    fireEvent.pointerMove(canvas, { pointerId: 26, clientX: 150, clientY: 50 })
    expect(canvas.style.cursor).toBe('move')

    rerender(<ImageViewer scene={createScene()} fileName="photo.png" editorCursor={editorCursor} />)

    // Cleanup эффекта [scene] обнулил hover-точку: базовый курсор, функция не дёргается.
    expect(canvas.style.cursor).toBe('default')
    expect(editorCursor).toHaveBeenCalledTimes(1)
  })
})
