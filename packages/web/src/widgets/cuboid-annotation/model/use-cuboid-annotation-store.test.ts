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
      classId: 'Тест',
      position: [1, 2, 3],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    const snapshot = useCuboidAnnotationStore.getState()
    expect(snapshot.cuboids).toHaveLength(1)
    expect(snapshot.selectedId).toBe(newIdent)
    expect(snapshot.cuboids[0]?.classId).toBe('Тест')

    useCuboidAnnotationStore.getState().updateCuboidClass(newIdent, 'Авто')

    expect(useCuboidAnnotationStore.getState().cuboids[0]?.classId).toBe('Авто')
  })

  it('removeCuboid удаляет бокс и снимает выделение только для этого id', () => {
    const firstId = useCuboidAnnotationStore.getState().addCuboid({
      classId: 'Первый',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    expect(useCuboidAnnotationStore.getState().selectedId).toBe(firstId)

    useCuboidAnnotationStore.getState().removeCuboid(firstId)
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
    expect(useCuboidAnnotationStore.getState().selectedId).toBeNull()

    const alphaId = useCuboidAnnotationStore.getState().addCuboid({
      classId: 'Альфа',
      position: [1, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    const betaId = useCuboidAnnotationStore.getState().addCuboid({
      classId: 'Бета',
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
      classId: 'Старый',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    useCuboidAnnotationStore.getState().replaceCuboids([
      {
        id: 'new-id',
        classId: 'Новый',
        position: [1, 1, 1],
        rotation: [0, 0, 0],
        scale: [2, 2, 2],
      },
    ])

    const snapshot = useCuboidAnnotationStore.getState()
    expect(snapshot.cuboids).toHaveLength(1)
    expect(snapshot.cuboids[0]?.classId).toBe('Новый')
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
      classId: 'Объект',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(1)

    useCuboidAnnotationStore.getState().undo()
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)

    useCuboidAnnotationStore.getState().redo()
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(1)
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.classId).toBe('Объект')
  })

  it('undo восстанавливает удалённый бокс', () => {
    const store = useCuboidAnnotationStore.getState()
    const id = store.addCuboid({
      classId: 'Объект',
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
      classId: 'Объект',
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
      classId: 'A',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    const b = store.addCuboid({
      classId: 'B',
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
      classId: 'Объект',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    useCuboidAnnotationStore.getState().undo()
    expect(useCuboidAnnotationStore.getState().redoStack).toHaveLength(1)

    useCuboidAnnotationStore.getState().addCuboid({
      classId: 'Другой',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    expect(useCuboidAnnotationStore.getState().redoStack).toHaveLength(0)
  })

  it('clearAll и replaceCuboids сбрасывают историю (смена сцены)', () => {
    const store = useCuboidAnnotationStore.getState()
    store.addCuboid({
      classId: 'Объект',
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
      .addCuboid({ classId: 'X', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
    useCuboidAnnotationStore.getState().replaceCuboids([])
    expect(useCuboidAnnotationStore.getState().undoStack).toHaveLength(0)

    // undo после сброса — no-op
    useCuboidAnnotationStore.getState().undo()
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
  })

  it('выделение сбрасывается, если после undo бокса больше нет', () => {
    const store = useCuboidAnnotationStore.getState()
    store.addCuboid({
      classId: 'Объект',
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
        classId: `Объект ${String(i)}`,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      })
    }
    expect(useCuboidAnnotationStore.getState().undoStack).toHaveLength(50)
  })
})

describe('duplicateCuboid', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
  })

  it('создаёт копию рядом с оригиналом (смещение по локальной X на ширину)', () => {
    const store = useCuboidAnnotationStore.getState()
    const sourceId = store.addCuboid({
      classId: 'car',
      position: [1, 2, 0.75],
      rotation: [0, 0, 0],
      scale: [4, 2, 1.5],
    })

    const copyId = useCuboidAnnotationStore.getState().duplicateCuboid(sourceId)

    const state = useCuboidAnnotationStore.getState()
    expect(state.cuboids).toHaveLength(2)
    expect(copyId).not.toBeNull()
    expect(copyId).not.toBe(sourceId)

    const copy = state.cuboids.find((c) => c.id === copyId)
    expect(copy?.classId).toBe('car')
    expect(copy?.position[0]).toBeCloseTo(5)
    expect(copy?.position[1]).toBeCloseTo(2)
    expect(copy?.position[2]).toBeCloseTo(0.75)
    expect(copy?.rotation).toEqual([0, 0, 0])
    expect(copy?.scale).toEqual([4, 2, 1.5])
  })

  it('учитывает поворот оригинала при смещении копии', () => {
    const store = useCuboidAnnotationStore.getState()
    const sourceId = store.addCuboid({
      classId: 'car',
      position: [0, 0, 0],
      rotation: [0, 0, Math.PI / 2],
      scale: [4, 2, 1.5],
    })

    const copyId = useCuboidAnnotationStore.getState().duplicateCuboid(sourceId)
    const copy = useCuboidAnnotationStore.getState().cuboids.find((c) => c.id === copyId)

    expect(copy?.position[0]).toBeCloseTo(0)
    expect(copy?.position[1]).toBeCloseTo(4)
  })

  it('копия становится выделенной, undo убирает её', () => {
    const store = useCuboidAnnotationStore.getState()
    const sourceId = store.addCuboid({
      classId: 'car',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [4, 2, 1.5],
    })

    const copyId = useCuboidAnnotationStore.getState().duplicateCuboid(sourceId)
    expect(useCuboidAnnotationStore.getState().selectedId).toBe(copyId)

    useCuboidAnnotationStore.getState().undo()
    const state = useCuboidAnnotationStore.getState()
    expect(state.cuboids).toHaveLength(1)
    expect(state.cuboids[0]?.id).toBe(sourceId)
    expect(state.selectedId).toBeNull()
  })

  it('возвращает null для несуществующего id', () => {
    expect(useCuboidAnnotationStore.getState().duplicateCuboid('missing')).toBeNull()
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
  })
})
