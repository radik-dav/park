import { create } from 'zustand'

export type AnnotationSaveStatus = 'idle' | 'saved' | 'unsaved'

interface AnnotationSaveStatusState {
  status: AnnotationSaveStatus
  markUnsaved: () => void
  markSaved: () => void
  reset: () => void
}

export const useAnnotationSaveStatusStore = create<AnnotationSaveStatusState>((set) => ({
  status: 'idle',

  markUnsaved: () => {
    set({ status: 'unsaved' })
  },

  markSaved: () => {
    set({ status: 'saved' })
  },

  reset: () => {
    set({ status: 'idle' })
  },
}))
