import type { ReactElement } from 'react'

import type { OpenHfSceneTarget } from '@/features/open-scene'

import { useImportFromHuggingFaceStore } from '../model/import-from-huggingface-store'
import { DatasetSearchStep } from './dataset-search-step'
import { DatasetTreeStep } from './dataset-tree-step'
import { ImportProgressStep } from './import-progress-step'

export interface ImportFromHuggingFaceDialogProps {
  onOpenScene: (target: OpenHfSceneTarget) => void
}

const STEP_TITLES = {
  search: 'Импорт с HuggingFace — поиск датасета',
  tree: 'Импорт с HuggingFace — выбор файлов',
  progress: 'Импорт с HuggingFace — загрузка',
} as const

/** Wizard-диалог импорта: поиск → дерево файлов → прогресс (ADR-014). */
export function ImportFromHuggingFaceDialog({
  onOpenScene,
}: ImportFromHuggingFaceDialogProps): ReactElement | null {
  const isOpen = useImportFromHuggingFaceStore((state) => state.isOpen)
  const step = useImportFromHuggingFaceStore((state) => state.step)
  const close = useImportFromHuggingFaceStore((state) => state.close)

  if (!isOpen) {
    return null
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={STEP_TITLES[step]}
      className="fixed inset-0 z-40 flex items-center justify-center bg-base/70 p-4"
      onClick={() => {
        // На шаге прогресса подложка не закрывает диалог — защита от случайной отмены.
        if (step !== 'progress') {
          close()
        }
      }}
    >
      <div
        className="flex h-[32rem] w-full max-w-2xl flex-col rounded-lg border border-edge bg-surface p-4 shadow-xl"
        onClick={(event) => {
          event.stopPropagation()
        }}
      >
        <h2 className="mb-3 text-sm font-semibold text-fg">{STEP_TITLES[step]}</h2>
        {step === 'search' ? <DatasetSearchStep /> : null}
        {step === 'tree' ? <DatasetTreeStep /> : null}
        {step === 'progress' ? <ImportProgressStep onOpenScene={onOpenScene} /> : null}
      </div>
    </div>
  )
}
