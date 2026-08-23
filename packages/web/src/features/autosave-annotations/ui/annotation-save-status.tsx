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
    <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
      {STATUS_LABELS[status]}
    </p>
  )
}
