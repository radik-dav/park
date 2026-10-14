import { create } from 'zustand'

import { fetchScenes } from '../api/scenes-api'
import type { SceneSummary } from './scene-summary'

export type SceneLibraryStatus = 'idle' | 'loading' | 'loaded' | 'error'

interface SceneLibraryState {
  scenes: SceneSummary[]
  status: SceneLibraryStatus
  refresh: () => Promise<void>
}

export const useSceneLibraryStore = create<SceneLibraryState>((set) => ({
  scenes: [],
  status: 'idle',
  refresh: async () => {
    set({ status: 'loading' })
    try {
      const scenes = await fetchScenes()
      set({ scenes, status: 'loaded' })
    } catch {
      set({ scenes: [], status: 'error' })
    }
  },
}))
