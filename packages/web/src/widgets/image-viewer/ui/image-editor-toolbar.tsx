import { Hexagon, MapPin, MousePointer2, Spline, Square, type LucideIcon } from 'lucide-react'
import type { ReactElement } from 'react'

import type { ImageAnnotationTool } from '@/entities/annotation/model/image-annotation'
import { IconButton } from '@/shared/ui/icon-button'
import { Toolbar } from '@/shared/ui/toolbar'

interface ToolOption {
  readonly value: ImageAnnotationTool
  readonly label: string
  readonly icon: LucideIcon
}

const TOOLS: readonly ToolOption[] = [
  { value: 'select', label: 'Выбор (V)', icon: MousePointer2 },
  { value: 'rect', label: 'Прямоугольник (R)', icon: Square },
  { value: 'polygon', label: 'Полигон (P)', icon: Hexagon },
  { value: 'polyline', label: 'Ломаная (L)', icon: Spline },
  { value: 'point', label: 'Точка (K)', icon: MapPin },
]

export interface ImageEditorToolbarProps {
  readonly tool: ImageAnnotationTool
  readonly canCreate: boolean
  readonly onToolChange: (tool: ImageAnnotationTool) => void
}

export function ImageEditorToolbar({
  tool,
  canCreate,
  onToolChange,
}: ImageEditorToolbarProps): ReactElement {
  return (
    <div className="absolute left-3 top-3 z-10 flex flex-col items-start gap-2">
      <Toolbar aria-label="Инструменты разметки изображения">
        {TOOLS.map(({ value, label, icon: Icon }) => (
          <IconButton
            key={value}
            label={label}
            aria-pressed={tool === value}
            className={tool === value ? 'bg-raised text-fg' : undefined}
            disabled={value !== 'select' && !canCreate}
            onClick={() => {
              onToolChange(value)
            }}
          >
            <Icon size={16} aria-hidden="true" />
          </IconButton>
        ))}
      </Toolbar>
      {!canCreate && (
        <span className="rounded-md border border-edge bg-surface/90 px-2 py-1 text-xs text-muted shadow-lg backdrop-blur">
          Сначала создайте класс
        </span>
      )}
    </div>
  )
}
