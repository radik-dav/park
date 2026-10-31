import { beforeEach, describe, expect, it } from 'vitest'

import { useImageAnnotationStore } from './use-image-annotation-store'

const bounds = { width: 100, height: 80 }
const rect = { type: 'rect' as const, rect: { x: 1, y: 2, width: 10, height: 20 } }

beforeEach(() => {
  useImageAnnotationStore.getState().clearAll()
})

describe('image annotation store', () => {
  it('создаёт объект одной записью, удаляет missing как no-op и восстанавливает объект', () => {
    const id = useImageAnnotationStore.getState().addObject({ classId: 'car', shape: rect })

    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(1)
    expect(useImageAnnotationStore.getState().selectedId).toBe(id)
    useImageAnnotationStore.getState().removeObject('missing')
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(1)

    useImageAnnotationStore.getState().removeObject(id)
    expect(useImageAnnotationStore.getState().selectedId).toBeNull()
    useImageAnnotationStore.getState().undo()
    expect(useImageAnnotationStore.getState().objects[0]?.id).toBe(id)
  })

  it('один commitShape = одна запись, новая правка очищает redo', () => {
    const id = useImageAnnotationStore.getState().addObject({ classId: 'car', shape: rect })
    useImageAnnotationStore.getState().undo()
    useImageAnnotationStore.getState().redo()

    useImageAnnotationStore.getState().commitShape(id, { type: 'point', point: { x: 4, y: 5 } })

    expect(useImageAnnotationStore.getState().redoStack).toEqual([])
    expect(useImageAnnotationStore.getState().objects[0]?.shape.type).toBe('point')
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(2)
  })

  it('не создаёт запись для no-change geometry и class', () => {
    const id = useImageAnnotationStore.getState().addObject({ classId: 'car', shape: rect })
    const before = useImageAnnotationStore.getState().undoStack

    useImageAnnotationStore.getState().commitShape(id, rect)
    useImageAnnotationStore.getState().updateObjectClass(id, 'car')

    expect(useImageAnnotationStore.getState().undoStack).toBe(before)
  })

  it('теги входят в историю без дублей, draft не входит', () => {
    useImageAnnotationStore.getState().toggleTag('night')
    useImageAnnotationStore.getState().toggleTag('night')

    expect(useImageAnnotationStore.getState().tags).toEqual([])
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(2)
    useImageAnnotationStore.getState().setDraft({
      type: 'polygon',
      points: [{ x: 0, y: 0 }],
    })
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(2)
    useImageAnnotationStore.getState().cancelDraft()
    expect(useImageAnnotationStore.getState().draft).toBeNull()
  })

  it('завершает rect и path, удаляя повторный хвост double-click', () => {
    useImageAnnotationStore.getState().setActiveClassId('car')
    useImageAnnotationStore.getState().setDraft({
      type: 'rect',
      start: { x: 20, y: 20 },
      current: { x: 10, y: 5 },
    })
    expect(useImageAnnotationStore.getState().completeDraft(bounds)).not.toBeNull()
    expect(useImageAnnotationStore.getState().objects[0]?.shape).toEqual({
      type: 'rect',
      rect: { x: 10, y: 5, width: 10, height: 15 },
    })

    useImageAnnotationStore.getState().setDraft({
      type: 'polygon',
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: 10 },
        { x: 0, y: 10 },
      ],
    })
    useImageAnnotationStore.getState().completeDraft(bounds)
    const polygon = useImageAnnotationStore.getState().objects[1]?.shape
    expect(polygon?.type === 'polygon' ? polygon.polygon.points : null).toHaveLength(3)
  })

  it('отклоняет слишком маленький rect и сохраняет незавершённый path draft', () => {
    useImageAnnotationStore.getState().setActiveClassId('car')
    useImageAnnotationStore.getState().setDraft({
      type: 'rect',
      start: { x: 1, y: 1 },
      current: { x: 1.5, y: 1 },
    })
    expect(useImageAnnotationStore.getState().completeDraft(bounds)).toBeNull()
    expect(useImageAnnotationStore.getState().objects).toEqual([])
    expect(useImageAnnotationStore.getState().draft).toBeNull()

    useImageAnnotationStore.getState().setDraft({
      type: 'polyline',
      points: [{ x: 0, y: 0 }],
    })
    expect(useImageAnnotationStore.getState().completeDraft(bounds)).toBeNull()
    expect(useImageAnnotationStore.getState().draft).not.toBeNull()
    expect(useImageAnnotationStore.getState().undoStack).toEqual([])
  })

  it('replaceAll атомарно восстанавливает objects/tags и очищает историю', () => {
    useImageAnnotationStore.getState().addObject({ classId: 'car', shape: rect })
    useImageAnnotationStore.getState().replaceAll({
      objects: [{ id: 'saved', classId: 'car', shape: rect }],
      tags: ['road'],
    })

    expect(useImageAnnotationStore.getState().objects).toHaveLength(1)
    expect(useImageAnnotationStore.getState().tags).toEqual(['road'])
    expect(useImageAnnotationStore.getState().undoStack).toEqual([])
    expect(useImageAnnotationStore.getState().redoStack).toEqual([])
    expect(useImageAnnotationStore.getState().selectedId).toBeNull()
  })

  it('ограничивает историю 50 записями', () => {
    for (let index = 0; index < 55; index += 1) {
      useImageAnnotationStore.getState().toggleTag(`tag-${String(index)}`)
    }

    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(50)
  })
})
