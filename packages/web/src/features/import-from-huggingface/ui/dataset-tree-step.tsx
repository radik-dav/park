import { ArrowLeft, File, Folder } from 'lucide-react'
import type { ReactElement } from 'react'

import { Button } from '@/shared/ui/button'

import { useImportFromHuggingFaceStore } from '../model/import-from-huggingface-store'

function formatSize(size: number | null): string {
  if (size === null) {
    return 'размер неизвестен'
  }
  if (size >= 1024 * 1024) {
    return `${(size / (1024 * 1024)).toFixed(1)} МБ`
  }
  return `${(size / 1024).toFixed(1)} КБ`
}

/** Шаг 2: дерево файлов датасета с выбором importable-файлов. */
export function DatasetTreeStep(): ReactElement {
  const dataset = useImportFromHuggingFaceStore((state) => state.dataset)
  const treePath = useImportFromHuggingFaceStore((state) => state.treePath)
  const treeEntries = useImportFromHuggingFaceStore((state) => state.treeEntries)
  const treeStatus = useImportFromHuggingFaceStore((state) => state.treeStatus)
  const selectedPaths = useImportFromHuggingFaceStore((state) => state.selectedPaths)
  const navigateTree = useImportFromHuggingFaceStore((state) => state.navigateTree)
  const backToSearch = useImportFromHuggingFaceStore((state) => state.backToSearch)
  const togglePath = useImportFromHuggingFaceStore((state) => state.togglePath)
  const startImport = useImportFromHuggingFaceStore((state) => state.startImport)

  const parentPath = treePath.includes('/') ? treePath.slice(0, treePath.lastIndexOf('/')) : ''

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-2 text-xs text-muted">
        <Button variant="ghost" size="sm" onClick={backToSearch}>
          <ArrowLeft size={14} aria-hidden="true" />
          Поиск
        </Button>
        <span className="truncate">
          {dataset?.owner}/{dataset?.name}
          {treePath !== '' ? ` / ${treePath}` : ''}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-edge">
        {treeStatus === 'loading' ? (
          <p className="px-3 py-6 text-center text-xs text-muted">Загрузка…</p>
        ) : null}
        {treeStatus === 'error' ? (
          <p className="px-3 py-6 text-center text-xs text-danger" role="alert">
            Не удалось загрузить содержимое каталога.
          </p>
        ) : null}
        {treeStatus === 'loaded' ? (
          <ul className="divide-y divide-edge">
            {treePath !== '' ? (
              <li>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-muted hover:bg-raised"
                  onClick={() => void navigateTree(parentPath)}
                >
                  <Folder size={14} aria-hidden="true" />
                  ..
                </button>
              </li>
            ) : null}
            {treeEntries.map((entry) => {
              const name = entry.path.split('/').pop() ?? entry.path
              if (entry.type === 'directory') {
                return (
                  <li key={entry.path}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-fg hover:bg-raised"
                      onClick={() => void navigateTree(entry.path)}
                    >
                      <Folder size={14} aria-hidden="true" className="text-muted" />
                      {name}
                    </button>
                  </li>
                )
              }
              const selected = selectedPaths.includes(entry.path)
              return (
                <li key={entry.path}>
                  <label
                    className={`flex items-center gap-2 px-3 py-1.5 text-sm ${
                      entry.importable ? 'cursor-pointer hover:bg-raised' : 'opacity-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      disabled={!entry.importable}
                      onChange={() => {
                        togglePath(entry.path)
                      }}
                      className="accent-accent"
                      aria-label={`Выбрать ${name}`}
                    />
                    <File size={14} aria-hidden="true" className="text-muted" />
                    <span className="min-w-0 flex-1 truncate text-fg">{name}</span>
                    <span className="shrink-0 text-xs text-muted">
                      {entry.importable ? formatSize(entry.size) : 'не поддерживается'}
                    </span>
                  </label>
                </li>
              )
            })}
            {treeEntries.length === 0 && treePath === '' ? (
              <li className="px-3 py-6 text-center text-xs text-muted">Датасет пуст.</li>
            ) : null}
          </ul>
        ) : null}
      </div>

      <div className="flex items-center justify-between">
        <span className="text-xs text-muted">Выбрано файлов: {selectedPaths.length}</span>
        <Button
          variant="primary"
          size="sm"
          disabled={selectedPaths.length === 0}
          onClick={() => void startImport()}
        >
          Импортировать ({selectedPaths.length})
        </Button>
      </div>
    </div>
  )
}
