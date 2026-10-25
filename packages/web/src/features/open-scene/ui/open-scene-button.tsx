import { FolderOpen } from 'lucide-react'
import type { ReactElement } from 'react'

import type { SceneKind } from '@/entities/scene'
import type { SceneSummary } from '@/features/scene-library'
import { IconButton } from '@/shared/ui/icon-button'

import { useExpectedSceneFileStore } from '../model/expected-scene-file-store'

/** Цель открытия HF-сцены: облако качается с backend, идентичность — sceneKey. */
export interface OpenHfSceneTarget {
  id: number
  sceneKey: string
  fileName: string
  kind: SceneKind
}

export interface OpenSceneButtonProps {
  scene: SceneSummary
  onPickFile: () => void
  /** Открытие server-side сцены (source='huggingface') без выбора локального файла. */
  onOpenHfScene?: (target: OpenHfSceneTarget) => void
}

export function OpenSceneButton({
  scene,
  onPickFile,
  onOpenHfScene,
}: OpenSceneButtonProps): ReactElement {
  const expectFile = useExpectedSceneFileStore((state) => state.expectFile)

  return (
    <IconButton
      label={`Открыть сцену ${scene.fileName}`}
      onClick={() => {
        if (scene.source === 'huggingface' && onOpenHfScene !== undefined) {
          onOpenHfScene({
            id: scene.id,
            sceneKey: scene.sceneKey,
            fileName: scene.fileName,
            kind: scene.kind,
          })
          return
        }
        expectFile(scene.sceneKey)
        onPickFile()
      }}
    >
      <FolderOpen size={16} aria-hidden="true" />
    </IconButton>
  )
}
