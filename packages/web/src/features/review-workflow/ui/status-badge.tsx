import type { ReactElement } from 'react'

import { SCENE_STATUS_LABELS, type SceneStatus } from '@/entities/scene'

const STATUS_CLASSES: Record<SceneStatus, string> = {
  draft: 'border-edge bg-surface text-muted',
  in_review: 'border-accent/40 bg-accent/15 text-accent',
  approved: 'border-transparent bg-accent text-accent-fg',
}

export interface StatusBadgeProps {
  readonly status: SceneStatus
}

/** Бейдж статуса review workflow (issue #59): черновик / на ревью / принята. */
export function StatusBadge({ status }: StatusBadgeProps): ReactElement {
  return (
    <span
      data-testid="scene-status-badge"
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATUS_CLASSES[status]}`}
    >
      {SCENE_STATUS_LABELS[status]}
    </span>
  )
}
