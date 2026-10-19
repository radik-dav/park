import { ArrowDownToLine, ArrowLeftToLine, ArrowRightToLine } from 'lucide-react'
import type { ReactElement } from 'react'

import { IconButton } from '@/shared/ui/icon-button'

import { useCameraPresetsStore, type CameraPreset } from '../model/use-camera-presets-store'

const PRESET_BUTTONS: readonly {
  preset: CameraPreset
  label: string
  icon: typeof ArrowDownToLine
}[] = [
  { preset: 'top', label: 'Вид сверху (7)', icon: ArrowDownToLine },
  { preset: 'front', label: 'Вид спереди (1)', icon: ArrowRightToLine },
  { preset: 'side', label: 'Вид сбоку (3)', icon: ArrowLeftToLine },
]

/** Кнопки пресетов камеры (issue #56, ADR-018): команда уходит в стор, применяет viewer. */
export function CameraPresetButtons(): ReactElement {
  const requestCameraPreset = useCameraPresetsStore((state) => state.requestCameraPreset)

  return (
    <>
      {PRESET_BUTTONS.map(({ preset, label, icon: Icon }) => (
        <IconButton
          key={preset}
          label={label}
          onClick={() => {
            requestCameraPreset(preset)
          }}
        >
          <Icon size={16} aria-hidden="true" />
        </IconButton>
      ))}
    </>
  )
}
