import { buildApiUrl } from '@/shared/api'

import { parseSseStream } from '../lib/parse-sse-stream'
import type { HfDatasetSummary, HfTreeEntry, ImportEvent } from '../model/types'

export async function searchHfDatasets(query: string, limit = 20): Promise<HfDatasetSummary[]> {
  const response = await fetch(
    buildApiUrl(`/api/huggingface/search?q=${encodeURIComponent(query)}&limit=${String(limit)}`)
  )

  if (!response.ok) {
    throw new Error('Не удалось найти датасеты на HuggingFace')
  }

  return (await response.json()) as HfDatasetSummary[]
}

export async function fetchHfTree(
  owner: string,
  name: string,
  path: string
): Promise<HfTreeEntry[]> {
  const response = await fetch(
    buildApiUrl(
      `/api/huggingface/datasets/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/tree?path=${encodeURIComponent(path)}`
    )
  )

  if (!response.ok) {
    throw new Error('Не удалось загрузить дерево файлов датасета')
  }

  return (await response.json()) as HfTreeEntry[]
}

/**
 * Запускает SSE-импорт списка файлов. Отмена — `signal.abort()`: backend
 * трактует разрыв соединения как отмену и удаляет недокачанные файлы (ADR-013).
 */
export async function startHfImport(
  owner: string,
  dataset: string,
  paths: string[],
  signal: AbortSignal
): Promise<AsyncGenerator<ImportEvent>> {
  const response = await fetch(buildApiUrl('/api/huggingface/import'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner, dataset, paths }),
    signal,
  })

  return parseSseStream(response)
}
