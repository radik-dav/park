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
