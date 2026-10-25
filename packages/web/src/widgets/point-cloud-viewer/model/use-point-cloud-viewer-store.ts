import type { SceneData } from '@/entities/scene'
import { create } from 'zustand'

export interface PointCloudViewerState {
  scene: SceneData | null
  sceneId: string | null
  fileName: string | null
  setScene: (scene: SceneData, fileName: string) => void
  clearScene: () => void
}

function generateSceneId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `scene-${Math.random().toString(36).slice(2, 11)}`
}

function closeImageAfterFrame(scene: SceneData | null): void {
  if (scene?.kind !== 'image') {
    return
  }
  const image = scene.image
  if (!('close' in image)) {
    return
  }
  requestAnimationFrame(() => {
    image.close()
  })
}

export const usePointCloudViewerStore = create<PointCloudViewerState>((set, get) => ({
  scene: null,
  sceneId: null,
  fileName: null,
  setScene: (scene, fileName) => {
    const previousScene = get().scene
    set({ scene, sceneId: generateSceneId(), fileName })
    if (previousScene !== scene) {
      closeImageAfterFrame(previousScene)
    }
  },
  clearScene: () => {
    const previousScene = get().scene
    set({ scene: null, sceneId: null, fileName: null })
    closeImageAfterFrame(previousScene)
  },
}))
