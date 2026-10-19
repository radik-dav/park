import type { SceneStatus } from '@/entities/scene'
import { apiFetch } from '@/shared/api'

/**
 * Поля, которые backend добавляет в ответ POST /api/annotations
 * поверх сохранённого документа (issue #59).
 */
export interface SaveAnnotationsExtras {
  /** Статус сцены после сохранения (автосброс не-draft → draft). */
  readonly sceneStatus?: SceneStatus | undefined
}

export async function saveAnnotations<TDocument extends object>(
  document: TDocument
): Promise<TDocument & SaveAnnotationsExtras> {
  const response = await apiFetch('/api/annotations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(document),
  })

  if (!response.ok) {
    throw new Error('Не удалось сохранить аннотации сцены')
  }

  return (await response.json()) as TDocument & SaveAnnotationsExtras
}

export async function loadAnnotations<TDocument extends object>(
  sceneId: string
): Promise<TDocument | null> {
  const response = await apiFetch(`/api/annotations/${encodeURIComponent(sceneId)}`)

  if (response.status === 404) {
    return null
  }

  if (!response.ok) {
    throw new Error('Не удалось загрузить аннотации сцены')
  }

  return (await response.json()) as TDocument
}
