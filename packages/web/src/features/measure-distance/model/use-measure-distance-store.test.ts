import { beforeEach, describe, expect, it } from 'vitest'

import { useMeasureDistanceStore } from './use-measure-distance-store'

describe('useMeasureDistanceStore', () => {
  beforeEach(() => {
    useMeasureDistanceStore.setState({ isActive: false, pointA: null, pointB: null })
  })

  it('первый клик ставит A, второй — B, третий начинает заново', () => {
    const store = useMeasureDistanceStore.getState()

    store.setMeasurePoint([0, 0, 0])
    expect(useMeasureDistanceStore.getState().pointA).toEqual([0, 0, 0])
    expect(useMeasureDistanceStore.getState().pointB).toBeNull()

    useMeasureDistanceStore.getState().setMeasurePoint([3, 4, 0])
    expect(useMeasureDistanceStore.getState().pointB).toEqual([3, 4, 0])

    useMeasureDistanceStore.getState().setMeasurePoint([9, 9, 9])
    expect(useMeasureDistanceStore.getState().pointA).toEqual([9, 9, 9])
    expect(useMeasureDistanceStore.getState().pointB).toBeNull()
  })

  it('resetMeasurement очищает точки, режим остаётся', () => {
    useMeasureDistanceStore.setState({ isActive: true, pointA: [0, 0, 0], pointB: [1, 1, 1] })

    useMeasureDistanceStore.getState().resetMeasurement()

    const state = useMeasureDistanceStore.getState()
    expect(state.pointA).toBeNull()
    expect(state.pointB).toBeNull()
    expect(state.isActive).toBe(true)
  })

  it('выключение режима очищает точки', () => {
    useMeasureDistanceStore.setState({ isActive: true, pointA: [0, 0, 0], pointB: [1, 1, 1] })

    useMeasureDistanceStore.getState().toggleMeasureMode()

    const state = useMeasureDistanceStore.getState()
    expect(state.isActive).toBe(false)
    expect(state.pointA).toBeNull()
    expect(state.pointB).toBeNull()
  })
})
