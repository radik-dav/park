import { buildApiUrl } from '@/shared/api'

import type { SceneSummary } from '../model/scene-summary'

export async function fetchScenes(): Promise<SceneSummary[]> {
  const response = await fetch(buildApiUrl('/api/scenes'))

  if (!response.ok) {
    throw new Error('Не удалось загрузить список сцен')
  }

  return (await response.json()) as SceneSummary[]
}

export async function deleteSceneRequest(id: number): Promise<void> {
  const response = await fetch(buildApiUrl(`/api/scenes/${String(id)}`), {
    method: 'DELETE',
  })

  if (!response.ok) {
    throw new Error('Не удалось удалить сцену')
  }
}
