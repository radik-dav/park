import type { PointCloudScene } from '@/entities/point-cloud'
import { create } from 'zustand'

interface PointCloudViewerState {
  scene: PointCloudScene | null
  setScene: (scene: PointCloudScene) => void
  clearScene: () => void
}

export const usePointCloudViewerStore = create<PointCloudViewerState>((set) => ({
  scene: null,
  setScene: (scene) => {
    set({ scene })
  },
  clearScene: () => {
    set({ scene: null })
  },
}))
