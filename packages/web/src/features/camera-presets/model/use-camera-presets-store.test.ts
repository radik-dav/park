import { beforeEach, describe, expect, it } from 'vitest'

import { useCameraPresetsStore } from './use-camera-presets-store'

describe('useCameraPresetsStore', () => {
  beforeEach(() => {
    useCameraPresetsStore.setState({ pendingPreset: null })
  })

  it('requestCameraPreset ставит пресет с нарастающим seq', () => {
    useCameraPresetsStore.getState().requestCameraPreset('top')
    expect(useCameraPresetsStore.getState().pendingPreset).toEqual({ preset: 'top', seq: 1 })

    useCameraPresetsStore.getState().requestCameraPreset('front')
    expect(useCameraPresetsStore.getState().pendingPreset).toEqual({ preset: 'front', seq: 2 })
  })

  it('повторный запрос того же пресета даёт новый seq', () => {
    useCameraPresetsStore.getState().requestCameraPreset('side')
    useCameraPresetsStore.getState().requestCameraPreset('side')

    const pending = useCameraPresetsStore.getState().pendingPreset
    expect(pending?.preset).toBe('side')
    expect(pending?.seq).toBe(2)
  })

  it('consumeCameraPreset обнуляет только совпавший seq', () => {
    useCameraPresetsStore.getState().requestCameraPreset('top')

    useCameraPresetsStore.getState().consumeCameraPreset(999)
    expect(useCameraPresetsStore.getState().pendingPreset).not.toBeNull()

    useCameraPresetsStore.getState().consumeCameraPreset(1)
    expect(useCameraPresetsStore.getState().pendingPreset).toBeNull()
  })
})
