import type { SceneSummary } from '../model/scene-summary'

function getAnnotationApiBaseUrl(): string {
  const configuredBaseUrl = import.meta.env.VITE_ANNOTATION_API_BASE_URL?.trim()
  if (configuredBaseUrl) {
    return configuredBaseUrl.replace(/\/+$/, '')
  }

  return import.meta.env.MODE === 'development' ? 'http://localhost:8080' : ''
}

function buildApiUrl(path: string): string {
  const baseUrl = getAnnotationApiBaseUrl()
  return baseUrl === '' ? path : `${baseUrl}${path}`
}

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
