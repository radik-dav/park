import type { SceneStatus } from '@/entities/scene'
import { apiFetch, readApiError } from '@/shared/api'

/** Актор события смены статуса (null — системное событие CLI-импорта). */
export interface ReviewEventActor {
  readonly id: number
  readonly username: string
}

/** Событие смены статуса — зеркало `ReviewEvent` backend (camelCase JSON). */
export interface ReviewEvent {
  readonly id: number
  readonly fromStatus: SceneStatus | null
  readonly toStatus: SceneStatus
  readonly actor: ReviewEventActor | null
  readonly comment: string | null
  /** true — автосброс в draft при правке не-draft сцены (не действие пользователя). */
  readonly auto: boolean
  readonly createdAt: string
}

export interface SetSceneStatusResult {
  readonly status: SceneStatus
  readonly event: ReviewEvent
}

/**
 * Смена статуса сцены (issue #59): POST /api/scenes/{id}/status.
 * Ошибки API (400/403/404/422) пробрасываются как ApiError с RU-текстом backend.
 */
export async function setSceneStatus(
  sceneId: number,
  to: SceneStatus,
  comment?: string
): Promise<SetSceneStatusResult> {
  const response = await apiFetch(`/api/scenes/${String(sceneId)}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(comment === undefined ? { to } : { to, comment }),
  })

  if (!response.ok) {
    throw await readApiError(response, 'Не удалось изменить статус сцены')
  }

  return (await response.json()) as SetSceneStatusResult
}

/** История смен статусов сцены (новые сверху). */
export async function fetchReviewEvents(sceneId: number): Promise<ReviewEvent[]> {
  const response = await apiFetch(`/api/scenes/${String(sceneId)}/review-events`)

  if (!response.ok) {
    throw await readApiError(response, 'Не удалось загрузить историю статусов')
  }

  const body = (await response.json()) as { events: ReviewEvent[] }
  return body.events
}
