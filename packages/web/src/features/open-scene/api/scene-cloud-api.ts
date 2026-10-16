import { buildApiUrl } from '@/shared/api'

/**
 * Скачивает кешированное облако HF-сцены с backend (`GET /api/scenes/{id}/cloud`,
 * ADR-012) и возвращает его как File для WASM-парсера.
 */
export async function fetchSceneCloudFile(sceneId: number, fileName: string): Promise<File> {
  const response = await fetch(buildApiUrl(`/api/scenes/${String(sceneId)}/cloud`))

  if (!response.ok) {
    throw new Error('Не удалось загрузить облако точек сцены')
  }

  const blob = await response.blob()
  return new File([blob], fileName)
}
