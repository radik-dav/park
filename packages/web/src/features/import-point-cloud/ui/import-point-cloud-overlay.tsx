import { Loader2, UploadCloud } from 'lucide-react'
import type { ReactElement } from 'react'

import { Button } from '@/shared/ui/button'
import { EmptyState } from '@/shared/ui/empty-state'
import type { ImportProgress } from '@/shared/wasm/worker-protocol'

import type { ImportStatus } from '../model/import-state'

export interface ImportPointCloudOverlayProps {
  status: ImportStatus
  message: string | null
  /** Этапный прогресс импорта (issue #110): reading — детерминантный бар, parsing — спиннер. */
  progress: ImportProgress | null
  onPickFile: () => void
  onCancel: () => void
}

export function ImportPointCloudOverlay({
  status,
  message,
  progress,
  onPickFile,
  onCancel,
}: ImportPointCloudOverlayProps): ReactElement {
  const readingPercent = progress?.stage === 'reading' ? Math.round(progress.fraction * 100) : null

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-base/80">
      <EmptyState
        icon={<UploadCloud size={40} strokeWidth={1.5} aria-hidden="true" />}
        title="Перетащите облако точек сюда"
        description="Поддерживаемые форматы: ASCII .pcd; .ply — ASCII и binary (little/big-endian), координаты вершин x, y, z; .las и сжатые .laz (LAS 1.0–1.4, laszip)"
      >
        <Button variant="secondary" onClick={onPickFile}>
          Выбрать файл
        </Button>
        {status === 'loading' ? (
          <div role="status" className="flex flex-col items-center gap-2">
            {progress?.stage === 'parsing' ? (
              <Loader2 size={16} className="animate-spin text-muted" aria-hidden="true" />
            ) : null}
            {message !== null ? <p className="text-xs text-muted">{message}</p> : null}
            {readingPercent !== null ? (
              <div
                role="progressbar"
                aria-label="Прогресс чтения файла"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={readingPercent}
                className="h-1.5 w-56 overflow-hidden rounded-full bg-raised"
              >
                <div
                  className="h-full bg-accent transition-[width]"
                  style={{ width: `${String(readingPercent)}%` }}
                />
              </div>
            ) : null}
            <Button variant="secondary" size="sm" onClick={onCancel}>
              Отмена
            </Button>
          </div>
        ) : null}
        {status === 'error' && message !== null ? (
          <p role="alert" className="text-xs text-danger">
            {message}
          </p>
        ) : null}
      </EmptyState>
    </div>
  )
}
