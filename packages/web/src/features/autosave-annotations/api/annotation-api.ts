function getAnnotationApiBaseUrl(): string {
  const configuredBaseUrl = import.meta.env.VITE_ANNOTATION_API_BASE_URL?.trim()
  if (configuredBaseUrl) {
    return configuredBaseUrl.replace(/\/+$/, '')
  }

  return import.meta.env.MODE === 'development' ? 'http://localhost:8080' : ''
}

function buildAnnotationApiUrl(path: string): string {
  const baseUrl = getAnnotationApiBaseUrl()
  return baseUrl === '' ? path : `${baseUrl}${path}`
}

export async function saveAnnotations<TDocument extends object>(
  document: TDocument
): Promise<TDocument> {
  const response = await fetch(buildAnnotationApiUrl('/api/annotations'), {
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
  const response = await fetch(
    buildAnnotationApiUrl(`/api/annotations/${encodeURIComponent(sceneId)}`)
  )

  if (response.status === 404) {
    return null
  }

  if (!response.ok) {
    throw new Error('Не удалось загрузить аннотации сцены')
  }

  return (await response.json()) as TDocument
}
