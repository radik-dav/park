import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ImageAnnotationShape } from '@/entities/annotation/model/image-annotation'
import type { ImageSceneData } from '@/entities/scene'
import { useAnnotationClassesStore } from '@/features/annotation-classes'

import { useImageAnnotationStore } from '../model/use-image-annotation-store'
import { ImageEditor } from './image-editor'

const scene: ImageSceneData = {
  kind: 'image',
  image: { width: 20, height: 10, close: vi.fn() },
  width: 20,
  height: 10,
}

const rectShape: ImageAnnotationShape = {
  type: 'rect',
  rect: { x: 1, y: 1, width: 4, height: 4 },
}

function prepareCanvas(): HTMLCanvasElement {
  const canvas = screen.getByRole<HTMLCanvasElement>('img', { name: 'Сцена image.png' })
  canvas.setPointerCapture = vi.fn()
  canvas.hasPointerCapture = vi.fn().mockReturnValue(false)
  canvas.releasePointerCapture = vi.fn()
  return canvas
}

describe('ImageEditor interactions', () => {
  const animationFrames: FrameRequestCallback[] = []

  beforeEach(() => {
    useImageAnnotationStore.getState().clearAll()
    useImageAnnotationStore.getState().setActiveClassId('car')
    useAnnotationClassesStore.setState({
      classes: [{ id: 'car', label: 'Автомобиль', color: '#ff0000' }],
      status: 'ready',
    })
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
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      strokeRect: vi.fn(),
      arc: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      setLineDash: vi.fn(),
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
    useImageAnnotationStore.getState().clearAll()
    useAnnotationClassesStore.setState({ classes: [], status: 'idle' })
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function renderEditor(): HTMLCanvasElement {
    render(<ImageEditor scene={scene} fileName="image.png" />)
    animationFrames.shift()?.(0)
    return prepareCanvas()
  }

  it('создаёт rect одной записью истории независимо от числа pointermove', () => {
    useImageAnnotationStore.getState().setTool('rect')
    const canvas = renderEditor()

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 40, clientY: 40 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 50, clientY: 50 })
    expect(useImageAnnotationStore.getState().objects).toHaveLength(0)
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(0)
    fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, clientX: 50, clientY: 50 })

    expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual({
      type: 'rect',
      rect: { x: 1, y: 1, width: 4, height: 4 },
    })
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(1)
  })

  it('зажатый пробел переводит drag в панораму без создания аннотации', () => {
    useImageAnnotationStore.getState().setTool('rect')
    const canvas = renderEditor()

    fireEvent.keyDown(window, { code: 'Space' })
    fireEvent.pointerDown(canvas, { pointerId: 9, button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(canvas, { pointerId: 9, clientX: 60, clientY: 60 })
    fireEvent.pointerUp(canvas, { pointerId: 9, button: 0, clientX: 60, clientY: 60 })
    fireEvent.keyUp(window, { code: 'Space' })

    expect(useImageAnnotationStore.getState().objects).toHaveLength(0)
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(0)
  })

  it('потеря фокуса окна сбрасывает зажатый пробел (панорама не залипает)', () => {
    useImageAnnotationStore.getState().setTool('rect')
    const canvas = renderEditor()

    // Пробел зажат, окно теряет фокус до keyup (переключение вкладки):
    // keyup по пробелу не придёт, но режим панорамы обязан сброситься.
    fireEvent.keyDown(window, { code: 'Space' })
    fireEvent(window, new Event('blur'))
    fireEvent.pointerDown(canvas, { pointerId: 10, button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(canvas, { pointerId: 10, clientX: 50, clientY: 50 })
    fireEvent.pointerUp(canvas, { pointerId: 10, button: 0, clientX: 50, clientY: 50 })

    expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual({
      type: 'rect',
      rect: { x: 1, y: 1, width: 4, height: 4 },
    })
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(1)
  })

  it('показывает курсор активного инструмента и переключает его без remount', () => {
    useImageAnnotationStore.getState().setTool('rect')
    const canvas = renderEditor()
    expect(canvas.style.cursor).toBe('crosshair')

    act(() => {
      useImageAnnotationStore.getState().setTool('polygon')
    })
    expect(canvas.style.cursor).toBe('crosshair')

    act(() => {
      useImageAnnotationStore.getState().setTool('polyline')
    })
    expect(canvas.style.cursor).toBe('crosshair')

    act(() => {
      useImageAnnotationStore.getState().setTool('point')
    })
    expect(canvas.style.cursor).toBe('cell')

    act(() => {
      useImageAnnotationStore.getState().setTool('select')
    })
    expect(canvas.style.cursor).toBe('default')
  })

  it('hover в select: курсор различает тело, handle и вершину (issue #169)', () => {
    useImageAnnotationStore.getState().setTool('select')
    useImageAnnotationStore.getState().replaceAll({
      objects: [
        { id: 'rect', classId: 'car', shape: rectShape },
        {
          id: 'polygon',
          classId: 'road',
          shape: {
            type: 'polygon',
            polygon: {
              points: [
                { x: 12, y: 6 },
                { x: 16, y: 6 },
                { x: 16, y: 9 },
              ],
            },
          },
        },
      ],
      tags: [],
    })
    useImageAnnotationStore.getState().selectObject('rect')
    const canvas = renderEditor()
    // fit-transform: scale 10, смещения 0 (canvas 200×100, сцена 20×10)

    // Пустое место → default
    fireEvent.pointerMove(canvas, { pointerId: 42, clientX: 150, clientY: 20 })
    expect(canvas.style.cursor).toBe('default')

    // Тело выбранного rect (вне handle) → move
    fireEvent.pointerMove(canvas, { pointerId: 42, clientX: 30, clientY: 30 })
    expect(canvas.style.cursor).toBe('move')

    // Handle nw (1,1) → nwse-resize, handle ne (5,1) → nesw-resize
    fireEvent.pointerMove(canvas, { pointerId: 42, clientX: 10, clientY: 10 })
    expect(canvas.style.cursor).toBe('nwse-resize')
    fireEvent.pointerMove(canvas, { pointerId: 42, clientX: 50, clientY: 10 })
    expect(canvas.style.cursor).toBe('nesw-resize')

    // Вершина выбранного polygon (12,6) → move
    act(() => {
      useImageAnnotationStore.getState().selectObject('polygon')
    })
    fireEvent.pointerMove(canvas, { pointerId: 42, clientX: 120, clientY: 60 })
    expect(canvas.style.cursor).toBe('move')
  })

  it('hover не переопределяет grab при зажатом пробеле (панорама)', () => {
    useImageAnnotationStore.getState().setTool('select')
    useImageAnnotationStore.getState().replaceAll({
      objects: [{ id: 'rect', classId: 'car', shape: rectShape }],
      tags: [],
    })
    useImageAnnotationStore.getState().selectObject('rect')
    const canvas = renderEditor()

    fireEvent.keyDown(window, { code: 'Space' })
    expect(canvas.style.cursor).toBe('grab')

    fireEvent.pointerMove(canvas, { pointerId: 42, clientX: 30, clientY: 30 })
    expect(canvas.style.cursor).toBe('grab')

    fireEvent.keyUp(window, { code: 'Space' })
    expect(canvas.style.cursor).toBe('default')
  })

  it('после pointerup над пустым местом курсор возвращается в default без нового hover', () => {
    useImageAnnotationStore.getState().setTool('select')
    useImageAnnotationStore.getState().replaceAll({
      objects: [{ id: 'rect', classId: 'car', shape: rectShape }],
      tags: [],
    })
    useImageAnnotationStore.getState().selectObject('rect')
    const canvas = renderEditor()

    fireEvent.pointerDown(canvas, { pointerId: 43, button: 0, clientX: 30, clientY: 30 })
    fireEvent.pointerMove(canvas, { pointerId: 43, clientX: 45, clientY: 45 })
    fireEvent.pointerUp(canvas, { pointerId: 43, button: 0, clientX: 140, clientY: 80 })
    expect(canvas.style.cursor).toBe('default')
  })

  it('после pointerup над телом курсор остаётся move без нового hover', () => {
    useImageAnnotationStore.getState().setTool('select')
    useImageAnnotationStore.getState().replaceAll({
      objects: [{ id: 'rect', classId: 'car', shape: rectShape }],
      tags: [],
    })
    useImageAnnotationStore.getState().selectObject('rect')
    const canvas = renderEditor()

    fireEvent.pointerDown(canvas, { pointerId: 43, button: 0, clientX: 30, clientY: 30 })
    fireEvent.pointerUp(canvas, { pointerId: 43, button: 0, clientX: 32, clientY: 32 })
    expect(canvas.style.cursor).toBe('move')
  })

  it('смена инструмента применяет hover-курсор по сохранённой точке без pointermove', () => {
    useImageAnnotationStore.getState().setTool('select')
    useImageAnnotationStore.getState().replaceAll({
      objects: [{ id: 'rect', classId: 'car', shape: rectShape }],
      tags: [],
    })
    useImageAnnotationStore.getState().selectObject('rect')
    const canvas = renderEditor()

    fireEvent.pointerMove(canvas, { pointerId: 44, clientX: 30, clientY: 30 })
    expect(canvas.style.cursor).toBe('move')

    act(() => {
      useImageAnnotationStore.getState().setTool('rect')
    })
    expect(canvas.style.cursor).toBe('crosshair')

    act(() => {
      useImageAnnotationStore.getState().setTool('select')
    })
    expect(canvas.style.cursor).toBe('move')
  })

  it('undo под неподвижным курсором обновляет курсор без pointermove (issue #179)', () => {
    useImageAnnotationStore.getState().setTool('select')
    const id = useImageAnnotationStore
      .getState()
      .addObject({ id: 'rect', classId: 'car', shape: rectShape })
    useImageAnnotationStore.getState().selectObject(id)
    const canvas = renderEditor()

    fireEvent.pointerMove(canvas, { pointerId: 45, clientX: 30, clientY: 30 })
    expect(canvas.style.cursor).toBe('move')

    // Объект под курсором удалён undo: курсор обязан протухнуть в default.
    act(() => {
      useImageAnnotationStore.getState().undo()
    })
    expect(useImageAnnotationStore.getState().objects).toHaveLength(0)
    expect(canvas.style.cursor).toBe('default')
  })

  it('зажатый пробел меняет курсор на grab, keyup возвращает курсор инструмента', () => {
    useImageAnnotationStore.getState().setTool('rect')
    const canvas = renderEditor()

    fireEvent.keyDown(window, { code: 'Space' })
    expect(canvas.style.cursor).toBe('grab')

    fireEvent.keyUp(window, { code: 'Space' })
    expect(canvas.style.cursor).toBe('crosshair')
  })

  it('перемещает выбранную форму и коммитит только pointerup', () => {
    useImageAnnotationStore.getState().replaceAll({
      objects: [{ id: 'rect', classId: 'car', shape: rectShape }],
      tags: [],
    })
    useImageAnnotationStore.getState().selectObject('rect')
    const canvas = renderEditor()

    fireEvent.pointerDown(canvas, { pointerId: 2, button: 0, clientX: 20, clientY: 20 })
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 40, clientY: 40 })
    expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual(rectShape)
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(0)
    fireEvent.pointerUp(canvas, { pointerId: 2, button: 0, clientX: 40, clientY: 40 })

    expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual({
      type: 'rect',
      rect: { x: 3, y: 3, width: 4, height: 4 },
    })
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(1)
  })

  it('изменяет rect через SE handle', () => {
    useImageAnnotationStore.getState().replaceAll({
      objects: [{ id: 'rect', classId: 'car', shape: rectShape }],
      tags: [],
    })
    useImageAnnotationStore.getState().selectObject('rect')
    const canvas = renderEditor()

    fireEvent.pointerDown(canvas, { pointerId: 3, button: 0, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(canvas, { pointerId: 3, clientX: 70, clientY: 60 })
    fireEvent.pointerUp(canvas, { pointerId: 3, button: 0, clientX: 70, clientY: 60 })

    expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual({
      type: 'rect',
      rect: { x: 1, y: 1, width: 6, height: 5 },
    })
  })

  it('двигает одну вершину polygon', () => {
    useImageAnnotationStore.getState().replaceAll({
      objects: [
        {
          id: 'polygon',
          classId: 'car',
          shape: {
            type: 'polygon',
            polygon: {
              points: [
                { x: 1, y: 1 },
                { x: 5, y: 1 },
                { x: 1, y: 5 },
              ],
            },
          },
        },
      ],
      tags: [],
    })
    useImageAnnotationStore.getState().selectObject('polygon')
    const canvas = renderEditor()

    fireEvent.pointerDown(canvas, { pointerId: 4, button: 0, clientX: 50, clientY: 10 })
    fireEvent.pointerMove(canvas, { pointerId: 4, clientX: 70, clientY: 20 })
    fireEvent.pointerUp(canvas, { pointerId: 4, button: 0, clientX: 70, clientY: 20 })

    expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual({
      type: 'polygon',
      polygon: {
        points: [
          { x: 1, y: 1 },
          { x: 7, y: 2 },
          { x: 1, y: 5 },
        ],
      },
    })
  })

  it('pointercancel отменяет transient-перемещение без истории', () => {
    useImageAnnotationStore.getState().replaceAll({
      objects: [{ id: 'rect', classId: 'car', shape: rectShape }],
      tags: [],
    })
    useImageAnnotationStore.getState().selectObject('rect')
    const canvas = renderEditor()

    fireEvent.pointerDown(canvas, { pointerId: 5, button: 0, clientX: 20, clientY: 20 })
    fireEvent.pointerMove(canvas, { pointerId: 5, clientX: 60, clientY: 60 })
    fireEvent.pointerCancel(canvas, { pointerId: 5 })
    fireEvent.pointerUp(canvas, { pointerId: 5, button: 0, clientX: 60, clientY: 60 })

    expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual(rectShape)
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(0)
  })

  it('Escape отменяет transient-перемещение без истории и сохраняет selection', () => {
    useImageAnnotationStore.getState().replaceAll({
      objects: [{ id: 'rect', classId: 'car', shape: rectShape }],
      tags: [],
    })
    useImageAnnotationStore.getState().selectObject('rect')
    const canvas = renderEditor()

    fireEvent.pointerDown(canvas, { pointerId: 5, button: 0, clientX: 20, clientY: 20 })
    fireEvent.pointerMove(canvas, { pointerId: 5, clientX: 60, clientY: 60 })
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.pointerUp(canvas, { pointerId: 5, button: 0, clientX: 60, clientY: 60 })

    expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual(rectShape)
    expect(useImageAnnotationStore.getState().selectedId).toBe('rect')
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(0)
  })

  it('Escape во время drag поглощается редактором раньше глобальных хоткеев', () => {
    useImageAnnotationStore.getState().replaceAll({
      objects: [{ id: 'rect', classId: 'car', shape: rectShape }],
      tags: [],
    })
    useImageAnnotationStore.getState().selectObject('rect')
    // Эмуляция use-annotation-keyboard-shortcuts (image): bubble-фаза, снимает selection.
    // Регистрируется до монтирования редактора — как хук в шелле приложения.
    const globalShortcuts = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        useImageAnnotationStore.getState().selectObject(null)
      }
    }
    window.addEventListener('keydown', globalShortcuts)

    try {
      const canvas = renderEditor()
      fireEvent.pointerDown(canvas, { pointerId: 8, button: 0, clientX: 20, clientY: 20 })
      fireEvent.pointerMove(canvas, { pointerId: 8, clientX: 60, clientY: 60 })
      fireEvent.keyDown(document.body, { key: 'Escape' })
      fireEvent.pointerUp(canvas, { pointerId: 8, button: 0, clientX: 60, clientY: 60 })

      expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual(rectShape)
      expect(useImageAnnotationStore.getState().selectedId).toBe('rect')
      expect(useImageAnnotationStore.getState().undoStack).toHaveLength(0)
    } finally {
      window.removeEventListener('keydown', globalShortcuts)
    }
  })

  it('создаёт point одним кликом и снимает selection кликом по пустому месту', () => {
    useImageAnnotationStore.getState().setTool('point')
    const canvas = renderEditor()

    fireEvent.pointerDown(canvas, { pointerId: 6, button: 0, clientX: 30, clientY: 40 })
    fireEvent.pointerUp(canvas, { pointerId: 6, button: 0, clientX: 30, clientY: 40 })
    expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual({
      type: 'point',
      point: { x: 3, y: 4 },
    })

    useImageAnnotationStore.getState().setTool('select')
    fireEvent.pointerDown(canvas, { pointerId: 7, button: 0, clientX: 190, clientY: 90 })
    fireEvent.pointerUp(canvas, { pointerId: 7, button: 0, clientX: 190, clientY: 90 })
    expect(useImageAnnotationStore.getState().selectedId).toBeNull()
  })

  it('завершает polygon двойным кликом без повторной последней вершины', () => {
    useImageAnnotationStore.getState().setTool('polygon')
    const canvas = renderEditor()

    for (const [pointerId, clientX, clientY] of [
      [8, 10, 10],
      [9, 50, 10],
      [10, 10, 50],
    ] as const) {
      fireEvent.pointerDown(canvas, { pointerId, button: 0, clientX, clientY })
      fireEvent.pointerUp(canvas, { pointerId, button: 0, clientX, clientY })
    }
    fireEvent.doubleClick(canvas, { clientX: 10, clientY: 50 })

    expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual({
      type: 'polygon',
      polygon: {
        points: [
          { x: 1, y: 1 },
          { x: 5, y: 1 },
          { x: 1, y: 5 },
        ],
      },
    })
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(1)
  })
})
