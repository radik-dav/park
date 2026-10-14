import type { ReactElement } from 'react'

import { ConfirmDialog } from '@/shared/ui/confirm-dialog'

import { useDeleteSceneStore } from '../model/delete-scene-store'

export function DeleteSceneConfirmDialog({
  onDeleted,
}: {
  onDeleted: () => void
}): ReactElement | null {
  const pendingScene = useDeleteSceneStore((state) => state.pendingScene)
  const cancelDelete = useDeleteSceneStore((state) => state.cancelDelete)
  const confirmDelete = useDeleteSceneStore((state) => state.confirmDelete)

  if (pendingScene === null) {
    return null
  }

  return (
    <ConfirmDialog
      title={`Удалить сцену ${pendingScene.fileName}?`}
      description="Будут удалены сцена и её аннотации. Это действие нельзя отменить."
      confirmLabel="Удалить"
      onConfirm={() => {
        void confirmDelete().then(onDeleted)
      }}
      onCancel={cancelDelete}
    />
  )
}
