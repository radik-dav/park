import { Trash2 } from 'lucide-react'
import type { ReactElement } from 'react'

import type { SceneSummary } from '@/features/scene-library'
import { IconButton } from '@/shared/ui/icon-button'

import { useDeleteSceneStore } from '../model/delete-scene-store'

export function DeleteSceneButton({ scene }: { scene: SceneSummary }): ReactElement {
  const requestDelete = useDeleteSceneStore((state) => state.requestDelete)

  return (
    <IconButton
      label={`Удалить сцену ${scene.fileName}`}
      onClick={() => {
        requestDelete(scene)
      }}
    >
      <Trash2 size={16} aria-hidden="true" />
    </IconButton>
  )
}
