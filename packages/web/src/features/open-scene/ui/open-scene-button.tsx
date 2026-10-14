import { FolderOpen } from 'lucide-react'
import type { ReactElement } from 'react'

import type { SceneSummary } from '@/features/scene-library'
import { IconButton } from '@/shared/ui/icon-button'

import { useExpectedSceneFileStore } from '../model/expected-scene-file-store'

export interface OpenSceneButtonProps {
  scene: SceneSummary
  onPickFile: () => void
}

export function OpenSceneButton({ scene, onPickFile }: OpenSceneButtonProps): ReactElement {
  const expectFile = useExpectedSceneFileStore((state) => state.expectFile)

  return (
    <IconButton
      label={`Открыть сцену ${scene.fileName}`}
      onClick={() => {
        expectFile(scene.sceneKey)
        onPickFile()
      }}
    >
      <FolderOpen size={16} aria-hidden="true" />
    </IconButton>
  )
}
