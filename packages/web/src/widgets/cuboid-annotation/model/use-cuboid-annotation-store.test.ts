import { beforeEach, describe, expect, it } from 'vitest'

import {
  radiansToDegrees,
  degreesToRadians,
  useCuboidAnnotationStore,
} from './use-cuboid-annotation-store'

describe('useCuboidAnnotationStore', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
  })

  it('после добавления бокса выбран добавленный и класс сохраняется', () => {
    const newIdent = useCuboidAnnotationStore.getState().addCuboid({
      className: 'Тест',
      position: [1, 2, 3],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    const snapshot = useCuboidAnnotationStore.getState()
    expect(snapshot.cuboids).toHaveLength(1)
    expect(snapshot.selectedId).toBe(newIdent)
    expect(snapshot.cuboids[0]?.className).toBe('Тест')

    useCuboidAnnotationStore.getState().updateCuboidClass(newIdent, 'Авто')

    expect(useCuboidAnnotationStore.getState().cuboids[0]?.className).toBe('Авто')
  })

  it('removeCuboid удаляет бокс и снимает выделение только для этого id', () => {
    const firstId = useCuboidAnnotationStore.getState().addCuboid({
      className: 'Первый',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    expect(useCuboidAnnotationStore.getState().selectedId).toBe(firstId)

    useCuboidAnnotationStore.getState().removeCuboid(firstId)
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
    expect(useCuboidAnnotationStore.getState().selectedId).toBeNull()

    const alphaId = useCuboidAnnotationStore.getState().addCuboid({
      className: 'Альфа',
      position: [1, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    const betaId = useCuboidAnnotationStore.getState().addCuboid({
      className: 'Бета',
      position: [2, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    useCuboidAnnotationStore.getState().selectCuboid(betaId)
    expect(useCuboidAnnotationStore.getState().selectedId).toBe(betaId)

    useCuboidAnnotationStore.getState().removeCuboid(alphaId)

    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(1)
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.id).toBe(betaId)
    expect(useCuboidAnnotationStore.getState().selectedId).toBe(betaId)
  })

  it('replaceCuboids заменяет список и сбрасывает выделение', () => {
    useCuboidAnnotationStore.getState().addCuboid({
      className: 'Старый',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    useCuboidAnnotationStore.getState().replaceCuboids([
      {
        id: 'new-id',
        className: 'Новый',
        position: [1, 1, 1],
        rotation: [0, 0, 0],
        scale: [2, 2, 2],
      },
    ])

    const snapshot = useCuboidAnnotationStore.getState()
    expect(snapshot.cuboids).toHaveLength(1)
    expect(snapshot.cuboids[0]?.className).toBe('Новый')
    expect(snapshot.selectedId).toBeNull()
  })

  it('degreesToRadians / radiansToDegrees согласованы для полного поворота', () => {
    const halfTurnDeg: [number, number, number] = [180, 0, 0]
    const rad = degreesToRadians(halfTurnDeg)
    const backDeg = radiansToDegrees(rad)
    expect(backDeg[0]).toBeCloseTo(180)
    expect(backDeg[1]).toBeCloseTo(0)
    expect(backDeg[2]).toBeCloseTo(0)
  })
})

describe('undo/redo история cuboids', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
  })

  it('undo отменяет добавление, redo возвращает', () => {
    const store = useCuboidAnnotationStore.getState()
    store.addCuboid({
      className: 'Объект',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(1)

    useCuboidAnnotationStore.getState().undo()
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)

    useCuboidAnnotationStore.getState().redo()
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(1)
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.className).toBe('Объект')
  })

  it('undo восстанавливает удалённый бокс', () => {
    const store = useCuboidAnnotationStore.getState()
    const id = store.addCuboid({
      className: 'Объект',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    useCuboidAnnotationStore.getState().removeCuboid(id)
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)

    useCuboidAnnotationStore.getState().undo()
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(1)
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.id).toBe(id)
  })

  it('склеивает серию transform-обновлений одного бокса в один шаг undo', () => {
    const store = useCuboidAnnotationStore.getState()
    const id = store.addCuboid({
      className: 'Объект',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    const s = () => useCuboidAnnotationStore.getState()
    s().updateCuboidTransform(id, { position: [1, 0, 0] })
    s().updateCuboidTransform(id, { position: [2, 0, 0] })
    s().updateCuboidTransform(id, { position: [3, 0, 0] })
    expect(s().cuboids[0]?.position[0]).toBe(3)

    // Один undo возвращает к позиции до серии (0), а не к промежуточной
    s().undo()
    expect(s().cuboids[0]?.position[0]).toBe(0)
  })

  it('разные бокы — отдельные шаги undo', () => {
    const store = useCuboidAnnotationStore.getState()
    const a = store.addCuboid({
      className: 'A',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    const b = store.addCuboid({
      className: 'B',
      position: [5, 5, 5],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    const s = () => useCuboidAnnotationStore.getState()
    s().updateCuboidTransform(a, { position: [1, 0, 0] })
    s().updateCuboidTransform(b, { position: [6, 5, 5] })

    s().undo()
    // Отменено последнее действие: позиция b вернулась, a — нет
    const cuboidB = s().cuboids.find((c) => c.id === b)
    const cuboidA = s().cuboids.find((c) => c.id === a)
    expect(cuboidB?.position[0]).toBe(5)
    expect(cuboidA?.position[0]).toBe(1)
  })

  it('новое действие после undo очищает redo-стек', () => {
    const store = useCuboidAnnotationStore.getState()
    store.addCuboid({
      className: 'Объект',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    useCuboidAnnotationStore.getState().undo()
    expect(useCuboidAnnotationStore.getState().redoStack).toHaveLength(1)

    useCuboidAnnotationStore.getState().addCuboid({
      className: 'Другой',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    expect(useCuboidAnnotationStore.getState().redoStack).toHaveLength(0)
  })

  it('clearAll и replaceCuboids сбрасывают историю (смена сцены)', () => {
    const store = useCuboidAnnotationStore.getState()
    store.addCuboid({
      className: 'Объект',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    expect(useCuboidAnnotationStore.getState().undoStack).toHaveLength(1)

    useCuboidAnnotationStore.getState().clearAll()
    expect(useCuboidAnnotationStore.getState().undoStack).toHaveLength(0)
    expect(useCuboidAnnotationStore.getState().redoStack).toHaveLength(0)

    useCuboidAnnotationStore
      .getState()
      .addCuboid({ className: 'X', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
    useCuboidAnnotationStore.getState().replaceCuboids([])
    expect(useCuboidAnnotationStore.getState().undoStack).toHaveLength(0)

    // undo после сброса — no-op
    useCuboidAnnotationStore.getState().undo()
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
  })

  it('выделение сбрасывается, если после undo бокса больше нет', () => {
    const store = useCuboidAnnotationStore.getState()
    store.addCuboid({
      className: 'Объект',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    const id = useCuboidAnnotationStore.getState().cuboids[0]?.id ?? ''

    useCuboidAnnotationStore.getState().selectCuboid(id)
    useCuboidAnnotationStore.getState().undo()
    expect(useCuboidAnnotationStore.getState().selectedId).toBeNull()
  })

  it('глубина истории ограничена 50 записями', () => {
    const store = useCuboidAnnotationStore.getState()
    for (let i = 0; i < 60; i += 1) {
      store.addCuboid({
        className: `Объект ${String(i)}`,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      })
    }
    expect(useCuboidAnnotationStore.getState().undoStack).toHaveLength(50)
  })
})
