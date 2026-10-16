import { buildApiUrl } from '@/shared/api'

export async function saveAnnotations<TDocument extends object>(
  document: TDocument
): Promise<TDocument> {
  const response = await fetch(buildApiUrl('/api/annotations'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(document),
  })

  if (!response.ok) {
    throw new Error('Не удалось сохранить аннотации сцены')
  }

  return (await response.json()) as TDocument
}

export async function loadAnnotations<TDocument extends object>(
  sceneId: string
): Promise<TDocument | null> {
  const response = await fetch(buildApiUrl(`/api/annotations/${encodeURIComponent(sceneId)}`))

  if (response.status === 404) {
    return null
  }

  if (!response.ok) {
    throw new Error('Не удалось загрузить аннотации сцены')
  }

  return (await response.json()) as TDocument
}
