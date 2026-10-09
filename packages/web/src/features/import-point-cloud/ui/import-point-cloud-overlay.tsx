import { UploadCloud } from 'lucide-react'
import type { ReactElement } from 'react'

import { Button } from '@/shared/ui/button'
import { EmptyState } from '@/shared/ui/empty-state'

import type { ImportStatus } from '../model/import-state'

export interface ImportPointCloudOverlayProps {
  status: ImportStatus
  message: string | null
  onPickFile: () => void
}

export function ImportPointCloudOverlay({
  status,
  message,
  onPickFile,
}: ImportPointCloudOverlayProps): ReactElement {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center">
      <EmptyState
        icon={<UploadCloud size={40} strokeWidth={1.5} aria-hidden="true" />}
        title="Перетащите облако точек сюда"
        description="Поддерживаемые форматы: ASCII .pcd; .ply — ASCII и binary (little/big-endian), координаты вершин x, y, z; .las и сжатые .laz (LAS 1.0–1.4, laszip)"
      >
        <Button variant="secondary" onClick={onPickFile}>
          Выбрать файл
        </Button>
        {status === 'loading' && message !== null ? (
          <p role="status" className="text-xs text-muted">
            {message}
          </p>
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
