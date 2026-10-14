import { create } from 'zustand'

interface ExpectedSceneFileState {
  /** Имя файла, которое обязан выбрать пользователь (открытие сцены из библиотеки). */
  expectedFileName: string | null
  expectFile: (fileName: string) => void
  clear: () => void
}

export const useExpectedSceneFileStore = create<ExpectedSceneFileState>((set) => ({
  expectedFileName: null,
  expectFile: (fileName) => {
    set({ expectedFileName: fileName })
  },
  clear: () => {
    set({ expectedFileName: null })
  },
}))
