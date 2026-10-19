import { create } from 'zustand'

export type MeasurePoint = [number, number, number]

interface MeasureDistanceState {
  isActive: boolean
  pointA: MeasurePoint | null
  pointB: MeasurePoint | null
  toggleMeasureMode: () => void
  /** Первый клик → A, второй → B, третий начинает новое измерение. */
  setMeasurePoint: (point: MeasurePoint) => void
  /** Сброс точек, режим остаётся включённым. */
  resetMeasurement: () => void
}

/**
 * Измерение расстояний (issue #57, ADR-019): режим-переключатель,
 * точки ставятся кликами по облаку в point-cloud-viewer.
 */
export const useMeasureDistanceStore = create<MeasureDistanceState>((set, get) => ({
  isActive: false,
  pointA: null,
  pointB: null,

  toggleMeasureMode: () => {
    const nextActive = !get().isActive
    set(nextActive ? { isActive: true } : { isActive: false, pointA: null, pointB: null })
  },

  setMeasurePoint: (point) => {
    const { pointA, pointB } = get()
    if (pointA === null || pointB !== null) {
      set({ pointA: point, pointB: null })
    } else {
      set({ pointB: point })
    }
  },

  resetMeasurement: () => {
    set({ pointA: null, pointB: null })
  },
}))
