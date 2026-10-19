import { create } from 'zustand'

export type AppView = 'login' | 'library' | 'editor'

interface AppViewState {
  view: AppView
  openLogin: () => void
  openLibrary: () => void
  openEditor: () => void
}

export const useAppViewStore = create<AppViewState>((set) => ({
  view: 'editor',
  openLogin: () => {
    set({ view: 'login' })
  },
  openLibrary: () => {
    set({ view: 'library' })
  },
  openEditor: () => {
    set({ view: 'editor' })
  },
}))
