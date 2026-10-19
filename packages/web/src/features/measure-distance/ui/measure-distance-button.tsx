import { Ruler } from 'lucide-react'
import type { ReactElement } from 'react'

import { IconButton } from '@/shared/ui/icon-button'

import { useMeasureDistanceStore } from '../model/use-measure-distance-store'

/** Переключатель режима измерения (issue #57): два клика по облаку → линия и расстояние. */
export function MeasureDistanceButton(): ReactElement {
  const isActive = useMeasureDistanceStore((state) => state.isActive)
  const toggleMeasureMode = useMeasureDistanceStore((state) => state.toggleMeasureMode)

  return (
    <IconButton label="Измерение (M)" aria-pressed={isActive} onClick={toggleMeasureMode}>
      <Ruler size={16} aria-hidden="true" />
    </IconButton>
  )
}
