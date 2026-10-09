import type { ReactElement } from 'react'

import { useAnnotationSaveStatusStore } from '../model/use-annotation-save-status-store'

const STATUS_LABELS = {
  saved: 'Сохранено',
  unsaved: 'Несохранённые изменения',
} as const

export function AnnotationSaveStatus(): ReactElement | null {
  const status = useAnnotationSaveStatusStore((state) => state.status)

  if (status === 'idle') {
    return null
  }

  return (
    <p role="status" className={status === 'saved' ? 'text-xs text-muted' : 'text-xs text-fg'}>
      {STATUS_LABELS[status]}
    </p>
  )
}
