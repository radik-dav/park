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

  it('degreesToRadians / radiansToDegrees согласованы для полного поворота', () => {
    const halfTurnDeg: [number, number, number] = [180, 0, 0]
    const rad = degreesToRadians(halfTurnDeg)
    const backDeg = radiansToDegrees(rad)
    expect(backDeg[0]).toBeCloseTo(180)
    expect(backDeg[1]).toBeCloseTo(0)
    expect(backDeg[2]).toBeCloseTo(0)
  })
})
