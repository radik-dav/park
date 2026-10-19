/**
 * Статус разметки сцены (issue #59) — зеркало `SceneStatus` backend
 * (snake_case, как в JSON API и БД).
 */
export type SceneStatus = 'draft' | 'in_review' | 'approved'

/** Подписи статусов для UI (RU, правило AGENTS.md). */
export const SCENE_STATUS_LABELS: Record<SceneStatus, string> = {
  draft: 'Черновик',
  in_review: 'На ревью',
  approved: 'Принята',
}

export function isSceneStatus(value: unknown): value is SceneStatus {
  return value === 'draft' || value === 'in_review' || value === 'approved'
}
