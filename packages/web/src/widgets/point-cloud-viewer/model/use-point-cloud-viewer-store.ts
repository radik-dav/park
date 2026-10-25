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

export const usePointCloudViewerStore = create<PointCloudViewerState>((set) => ({
  scene: null,
  sceneId: null,
  fileName: null,
  setScene: (scene, fileName) => {
    set({ scene, sceneId: generateSceneId(), fileName })
  },
  clearScene: () => {
    set({ scene: null, sceneId: null, fileName: null })
  },
}))
