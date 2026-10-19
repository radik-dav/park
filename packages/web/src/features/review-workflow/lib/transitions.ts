import type { SceneStatus } from '@/entities/scene'

/** Действие review workflow, доступное пользователю в UI (issue #59). */
export type ReviewAction = 'submit' | 'approve' | 'reject' | 'reopen'

export interface ReviewActionSpec {
  readonly action: ReviewAction
  /** Целевой статус перехода (тело POST /api/scenes/{id}/status). */
  readonly to: SceneStatus
  /** RU-подпись кнопки. */
  readonly label: string
  /** true — переход требует комментария (отклонение). */
  readonly requiresComment: boolean
}

export type ReviewRole = 'owner' | 'annotator'

const SUBMIT: ReviewActionSpec = {
  action: 'submit',
  to: 'in_review',
  label: 'Отправить на ревью',
  requiresComment: false,
}
const APPROVE: ReviewActionSpec = {
  action: 'approve',
  to: 'approved',
  label: 'Принять',
  requiresComment: false,
}
const REJECT: ReviewActionSpec = {
  action: 'reject',
  to: 'draft',
  label: 'Отклонить',
  requiresComment: true,
}
const REOPEN: ReviewActionSpec = {
  action: 'reopen',
  to: 'draft',
  label: 'Переоткрыть',
  requiresComment: false,
}

/**
 * Доступные действия по паре (статус сцены, роль пользователя) — чистая функция,
 * зеркало графа и прав из спеки 2026-10-19-review-workflow-design.md §3:
 * annotator может только отправить черновик на ревью, остальное — owner.
 */
export function availableReviewActions(
  status: SceneStatus,
  role: ReviewRole
): readonly ReviewActionSpec[] {
  if (status === 'draft') {
    return [SUBMIT]
  }
  if (role !== 'owner') {
    return []
  }
  if (status === 'in_review') {
    return [APPROVE, REJECT]
  }
  return [REOPEN]
}
