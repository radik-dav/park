import { CheckCircle2, File, XCircle } from 'lucide-react'
import type { ReactElement } from 'react'

import type { OpenHfSceneTarget } from '@/features/open-scene'
import { Button } from '@/shared/ui/button'

import { useImportFromHuggingFaceStore } from '../model/import-from-huggingface-store'

export interface ImportProgressStepProps {
  /** Открыть импортированную сцену во вьювере (sceneId → облако с backend). */
  onOpenScene: (target: OpenHfSceneTarget) => void
}

/** Шаг 3: прогресс импорта по SSE-событиям, отмена и открытие результата. */
export function ImportProgressStep({ onOpenScene }: ImportProgressStepProps): ReactElement {
  const dataset = useImportFromHuggingFaceStore((state) => state.dataset)
  const selectedPaths = useImportFromHuggingFaceStore((state) => state.selectedPaths)
  const progress = useImportFromHuggingFaceStore((state) => state.progress)
  const importing = useImportFromHuggingFaceStore((state) => state.importing)
  const cancelImport = useImportFromHuggingFaceStore((state) => state.cancelImport)
  const close = useImportFromHuggingFaceStore((state) => state.close)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <ul className="min-h-0 flex-1 divide-y divide-edge overflow-y-auto rounded-md border border-edge">
        {selectedPaths.map((path) => {
          const entry = progress[path]
          const name = path.split('/').pop() ?? path
          const percent =
            entry?.size != null && entry.size > 0
              ? Math.min(100, Math.round((entry.bytes / entry.size) * 100))
              : null
          return (
            <li key={path} className="px-3 py-2">
              <div className="flex items-center gap-2">
                <File size={14} aria-hidden="true" className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate text-sm text-fg">{name}</span>
                {entry?.status === 'done' ? (
                  <CheckCircle2 size={14} aria-hidden="true" className="shrink-0 text-accent" />
                ) : null}
                {entry?.status === 'error' ? (
                  <XCircle size={14} aria-hidden="true" className="shrink-0 text-danger" />
                ) : null}
                {entry?.status === 'done' && entry.sceneId !== undefined && dataset ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      onOpenScene({
                        id: entry.sceneId ?? 0,
                        sceneKey: `huggingface/${dataset.owner}/${dataset.name}/${path}`,
                        fileName: name,
                        kind: 'point_cloud',
                      })
                      close()
                    }}
                  >
                    Открыть
                  </Button>
                ) : null}
              </div>
              {entry?.status === 'error' ? (
                <p className="mt-1 text-xs text-danger" role="alert">
                  {entry.message ?? 'Ошибка импорта'}
                </p>
              ) : (
                <div
                  className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-raised"
                  role="progressbar"
                  aria-label={`Прогресс ${name}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent ?? undefined}
                >
                  <div
                    className={`h-full rounded-full bg-accent transition-[width] ${
                      percent === null && entry?.status === 'loading' ? 'w-1/3 animate-pulse' : ''
                    }`}
                    style={percent !== null ? { width: `${String(percent)}%` } : undefined}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>

      <div className="flex items-center justify-end gap-2">
        {importing ? (
          <Button variant="secondary" size="sm" onClick={cancelImport}>
            Отмена
          </Button>
        ) : (
          <Button variant="primary" size="sm" onClick={close}>
            Готово
          </Button>
        )}
      </div>
    </div>
  )
}
