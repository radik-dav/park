import { Database, Search } from 'lucide-react'
import { useEffect, type ReactElement } from 'react'

import { useImportFromHuggingFaceStore } from '../model/import-from-huggingface-store'

/** Шаг 1: поиск датасетов HuggingFace (debounce 300 мс + Enter). */
export function DatasetSearchStep(): ReactElement {
  const query = useImportFromHuggingFaceStore((state) => state.query)
  const datasets = useImportFromHuggingFaceStore((state) => state.datasets)
  const status = useImportFromHuggingFaceStore((state) => state.datasetsStatus)
  const setQuery = useImportFromHuggingFaceStore((state) => state.setQuery)
  const search = useImportFromHuggingFaceStore((state) => state.search)
  const selectDataset = useImportFromHuggingFaceStore((state) => state.selectDataset)

  useEffect(() => {
    if (query.trim() === '') {
      return
    }
    const timer = setTimeout(() => {
      void search()
    }, 300)
    return () => {
      clearTimeout(timer)
    }
  }, [query, search])

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="relative">
        <Search
          size={14}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
          }}
          placeholder="Поиск датасетов: lidar, point-cloud, 3d…"
          aria-label="Поиск датасетов HuggingFace"
          className="w-full rounded-md border border-edge bg-base py-1.5 pr-2.5 pl-8 text-sm text-fg placeholder:text-muted focus-visible:outline-2 focus-visible:outline-accent"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {status === 'idle' ? (
          <p className="px-1 py-6 text-center text-xs text-muted">
            Введите запрос, чтобы найти датасеты с облаками точек.
          </p>
        ) : null}
        {status === 'loading' ? (
          <p className="px-1 py-6 text-center text-xs text-muted">Поиск…</p>
        ) : null}
        {status === 'error' ? (
          <p className="px-1 py-6 text-center text-xs text-danger" role="alert">
            Не удалось выполнить поиск. Проверьте доступность backend.
          </p>
        ) : null}
        {status === 'loaded' && datasets.length === 0 ? (
          <p className="px-1 py-6 text-center text-xs text-muted">Ничего не найдено.</p>
        ) : null}
        {datasets.length > 0 ? (
          <ul className="divide-y divide-edge">
            {datasets.map((dataset) => (
              <li key={dataset.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-2 py-2 text-left hover:bg-raised"
                  onClick={() => void selectDataset(dataset.id)}
                >
                  <Database size={14} aria-hidden="true" className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-fg">{dataset.id}</span>
                    <span className="block truncate text-xs text-muted">
                      {dataset.tags.slice(0, 4).join(' · ')}
                      {dataset.tags.length > 0 ? ' · ' : ''}загрузок: {dataset.downloads}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  )
}
