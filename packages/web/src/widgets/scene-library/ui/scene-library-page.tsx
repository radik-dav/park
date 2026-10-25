import { CloudUpload } from 'lucide-react'
import type { ReactElement } from 'react'

import { DeleteSceneButton, DeleteSceneConfirmDialog } from '@/features/delete-scene'
import {
  ImportFromHuggingFaceButton,
  ImportFromHuggingFaceDialog,
} from '@/features/import-from-huggingface'
import { OpenSceneButton, type OpenHfSceneTarget } from '@/features/open-scene'
import { StatusBadge } from '@/features/review-workflow'
import { useSceneLibraryStore } from '@/features/scene-library'
import { Button } from '@/shared/ui/button'
import { EmptyState } from '@/shared/ui/empty-state'

import { formatRelativeTime } from '../lib/format-relative-time'

export interface SceneLibraryPageProps {
  onPickFile: () => void
  onOpenHfScene: (target: OpenHfSceneTarget) => void
}

export function SceneLibraryPage({
  onPickFile,
  onOpenHfScene,
}: SceneLibraryPageProps): ReactElement {
  const scenes = useSceneLibraryStore((state) => state.scenes)
  const status = useSceneLibraryStore((state) => state.status)
  const refresh = useSceneLibraryStore((state) => state.refresh)

  return (
    <section className="flex min-h-0 flex-1 flex-col bg-base" aria-label="Библиотека сцен">
      <div className="flex items-center justify-between border-b border-edge px-4 py-2">
        <h2 className="text-sm font-semibold text-fg">Библиотека сцен</h2>
        <div className="flex items-center gap-2">
          <ImportFromHuggingFaceButton />
          <Button variant="primary" size="sm" onClick={onPickFile}>
            <CloudUpload size={14} aria-hidden="true" />
            Выбрать файл
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {status === 'error' ? (
          <EmptyState
            icon={<CloudUpload size={32} aria-hidden="true" />}
            title="Не удалось загрузить список сцен"
            description="Проверьте доступность backend и попробуйте снова."
          >
            <Button variant="secondary" size="sm" onClick={() => void refresh()}>
              Повторить
            </Button>
          </EmptyState>
        ) : null}

        {status !== 'error' && scenes.length === 0 ? (
          <EmptyState
            icon={<CloudUpload size={32} aria-hidden="true" />}
            title="Нет размеченных сцен"
            description="Выберите облако точек или изображение, чтобы начать разметку."
          >
            <Button variant="primary" size="sm" onClick={onPickFile}>
              Выбрать файл
            </Button>
          </EmptyState>
        ) : null}

        {scenes.length > 0 ? (
          <ul className="divide-y divide-edge">
            {scenes.map((scene) => (
              <li key={scene.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-raised">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm text-fg">{scene.fileName}</span>
                    <StatusBadge status={scene.status} />
                  </div>
                  <div className="text-xs text-muted">
                    {scene.format.toUpperCase()} · объектов: {scene.objectCount} ·{' '}
                    {formatRelativeTime(scene.updatedAt)}
                  </div>
                </div>
                <OpenSceneButton
                  scene={scene}
                  onPickFile={onPickFile}
                  onOpenHfScene={onOpenHfScene}
                />
                <DeleteSceneButton scene={scene} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <DeleteSceneConfirmDialog
        onDeleted={() => {
          void refresh()
        }}
      />
      <ImportFromHuggingFaceDialog onOpenScene={onOpenHfScene} />
    </section>
  )
}
