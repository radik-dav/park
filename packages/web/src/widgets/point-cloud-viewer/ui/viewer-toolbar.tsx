import { Move3d, Plus, Rotate3d, Scale3d } from 'lucide-react'
import type { ReactElement } from 'react'

import { Button } from '@/shared/ui/button'
import { SegmentedControl, type SegmentedControlOption } from '@/shared/ui/segmented-control'
import { Toolbar, ToolbarDivider } from '@/shared/ui/toolbar'
import { useCuboidAnnotationStore, type TransformControlMode } from '@/widgets/cuboid-annotation'

const MODE_OPTIONS: readonly SegmentedControlOption<TransformControlMode>[] = [
  { value: 'translate', label: 'Перемещение (G)', icon: <Move3d size={14} aria-hidden="true" /> },
  { value: 'rotate', label: 'Вращение (R)', icon: <Rotate3d size={14} aria-hidden="true" /> },
  { value: 'scale', label: 'Масштаб (S)', icon: <Scale3d size={14} aria-hidden="true" /> },
]

export interface ViewerToolbarProps {
  disabled: boolean
  onAddCuboid: () => void
}

export function ViewerToolbar({ disabled, onAddCuboid }: ViewerToolbarProps): ReactElement {
  const transformMode = useCuboidAnnotationStore((state) => state.transformMode)
  const setTransformMode = useCuboidAnnotationStore((state) => state.setTransformMode)

  return (
    <div className="absolute left-3 top-3 z-10">
      <Toolbar>
        <Button variant="primary" size="sm" disabled={disabled} onClick={onAddCuboid}>
          <Plus size={14} aria-hidden="true" />
          Добавить бокс
        </Button>
        <ToolbarDivider />
        <SegmentedControl
          ariaLabel="Режим манипулятора"
          options={MODE_OPTIONS}
          value={transformMode}
          onChange={setTransformMode}
        />
      </Toolbar>
    </div>
  )
}
