import { create } from 'zustand'

export type CameraPreset = 'top' | 'front' | 'side'

export interface PendingCameraPreset {
  preset: CameraPreset
  /** Монотонный счётчик: повторный запрос того же пресета даёт новый seq. */
  seq: number
}

interface CameraPresetsState {
  pendingPreset: PendingCameraPreset | null
  requestCameraPreset: (preset: CameraPreset) => void
  consumeCameraPreset: (seq: number) => void
}

/**
 * Канал команд камере (ADR-018): features (шорткаты, кнопки) запрашивают пресет,
 * виджет point-cloud-viewer применяет его к локальным camera/controls и
 * подтверждает через consumeCameraPreset.
 */
export const useCameraPresetsStore = create<CameraPresetsState>((set, get) => ({
  pendingPreset: null,
  requestCameraPreset: (preset) => {
    const currentSeq = get().pendingPreset?.seq ?? 0
    set({ pendingPreset: { preset, seq: currentSeq + 1 } })
  },
  consumeCameraPreset: (seq) => {
    if (get().pendingPreset?.seq === seq) {
      set({ pendingPreset: null })
    }
  },
}))
