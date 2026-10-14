import { create } from 'zustand'

import type { SceneSummary } from '@/features/scene-library'
import { useToastStore } from '@/shared/ui/toast'

import { deleteSceneRequest } from '../api/delete-scene'

interface DeleteSceneState {
  pendingScene: SceneSummary | null
  isDeleting: boolean
  requestDelete: (scene: SceneSummary) => void
  cancelDelete: () => void
  confirmDelete: () => Promise<void>
}

export const useDeleteSceneStore = create<DeleteSceneState>((set, get) => ({
  pendingScene: null,
  isDeleting: false,
  requestDelete: (scene) => {
    set({ pendingScene: scene })
  },
  cancelDelete: () => {
    set({ pendingScene: null })
  },
  confirmDelete: async () => {
    const scene = get().pendingScene
    if (scene === null) {
      return
    }

    set({ isDeleting: true })
    try {
      await deleteSceneRequest(scene.id)
      useToastStore.getState().showToast('success', `Сцена ${scene.fileName} удалена`)
      set({ pendingScene: null })
    } catch {
      useToastStore.getState().showToast('error', 'Не удалось удалить сцену')
    } finally {
      set({ isDeleting: false })
    }
  },
}))
