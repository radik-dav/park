/**
 * Базовый URL backend API аннотаций.
 * Dev — http://localhost:8080 (прямой вызов, CORS на backend),
 * prod — относительные пути (`/api/...` отдаётся тем же сервером).
 */
export function getAnnotationApiBaseUrl(): string {
  const configuredBaseUrl = import.meta.env.VITE_ANNOTATION_API_BASE_URL?.trim()
  if (configuredBaseUrl) {
    return configuredBaseUrl.replace(/\/+$/, '')
  }

  return import.meta.env.MODE === 'development' ? 'http://localhost:8080' : ''
}

export function buildApiUrl(path: string): string {
  const baseUrl = getAnnotationApiBaseUrl()
  return baseUrl === '' ? path : `${baseUrl}${path}`
}
