import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { useCameraPresetsStore } from '../model/use-camera-presets-store'
import { CameraPresetButtons } from './camera-preset-buttons'

describe('CameraPresetButtons', () => {
  beforeEach(() => {
    useCameraPresetsStore.setState({ pendingPreset: null })
  })

  it.each([
    ['Вид сверху (7)', 'top'],
    ['Вид спереди (1)', 'front'],
    ['Вид сбоку (3)', 'side'],
  ] as const)('клик по «%s» запрашивает пресет %s', (label, preset) => {
    render(<CameraPresetButtons />)

    fireEvent.click(screen.getByRole('button', { name: label }))

    expect(useCameraPresetsStore.getState().pendingPreset).toEqual({ preset, seq: 1 })
  })
})
