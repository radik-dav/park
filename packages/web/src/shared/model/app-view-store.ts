import { create } from 'zustand'

export type AppView = 'library' | 'editor'

interface AppViewState {
  view: AppView
  openLibrary: () => void
  openEditor: () => void
}

export const useAppViewStore = create<AppViewState>((set) => ({
  view: 'editor',
  openLibrary: () => {
    set({ view: 'library' })
  },
  openEditor: () => {
    set({ view: 'editor' })
  },
}))
