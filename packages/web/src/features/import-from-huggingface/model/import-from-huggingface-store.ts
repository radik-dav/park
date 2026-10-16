import { create } from 'zustand'

import { useSceneLibraryStore } from '@/features/scene-library'
import { useToastStore } from '@/shared/ui/toast'

import { fetchHfTree, searchHfDatasets, startHfImport } from '../api/huggingface-api'
import type { HfDatasetSummary, HfTreeEntry, ImportEvent } from './types'

/** Лимит файлов на один импорт (дублирует ориентир backend, roadmap M8). */
export const MAX_IMPORT_FILES = 50

export type ImportStep = 'search' | 'tree' | 'progress'
export type LoadStatus = 'idle' | 'loading' | 'loaded' | 'error'

export interface FileProgress {
  status: 'pending' | 'loading' | 'done' | 'error'
  bytes: number
  size: number | null
  sceneId?: number
  message?: string
}

interface SelectedDataset {
  owner: string
  name: string
}

interface ImportFromHuggingFaceState {
  isOpen: boolean
  step: ImportStep
  query: string
  datasets: HfDatasetSummary[]
  datasetsStatus: LoadStatus
  dataset: SelectedDataset | null
  treePath: string
  treeEntries: HfTreeEntry[]
  treeStatus: LoadStatus
  selectedPaths: string[]
  progress: Record<string, FileProgress>
  importing: boolean

  open: () => void
  close: () => void
  setQuery: (query: string) => void
  search: () => Promise<void>
  selectDataset: (datasetId: string) => Promise<void>
  navigateTree: (path: string) => Promise<void>
  backToSearch: () => void
  togglePath: (path: string) => void
  startImport: () => Promise<void>
  cancelImport: () => void
}

const INITIAL_STATE = {
  isOpen: false,
  step: 'search' as ImportStep,
  query: '',
  datasets: [],
  datasetsStatus: 'idle' as LoadStatus,
  dataset: null,
  treePath: '',
  treeEntries: [],
  treeStatus: 'idle' as LoadStatus,
  selectedPaths: [],
  progress: {},
  importing: false,
}

let abortController: AbortController | null = null

function showToast(kind: 'error' | 'success' | 'info', message: string): void {
  useToastStore.getState().showToast(kind, message)
}

function applyEvent(
  progress: Record<string, FileProgress>,
  event: ImportEvent
): Record<string, FileProgress> {
  switch (event.type) {
    case 'file_started':
      return {
        ...progress,
        [event.filename]: {
          status: 'loading',
          bytes: 0,
          size: event.size,
        },
      }
    case 'file_progress': {
      const current = progress[event.filename]
      if (!current) {
        return progress
      }
      return { ...progress, [event.filename]: { ...current, bytes: event.bytes } }
    }
    case 'file_completed': {
      const current = progress[event.filename]
      if (!current) {
        return progress
      }
      return {
        ...progress,
        [event.filename]: { ...current, status: 'done', sceneId: event.sceneId },
      }
    }
    case 'error': {
      if (event.filename === null) {
        return progress
      }
      const current = progress[event.filename]
      if (!current) {
        return progress
      }
      return {
        ...progress,
        [event.filename]: { ...current, status: 'error', message: event.message },
      }
    }
    case 'import_done':
      return progress
  }
}

export const useImportFromHuggingFaceStore = create<ImportFromHuggingFaceState>((set, get) => ({
  ...INITIAL_STATE,

  open: () => {
    abortController?.abort()
    abortController = null
    set({ ...INITIAL_STATE, isOpen: true })
  },

  close: () => {
    abortController?.abort()
    abortController = null
    set({ ...INITIAL_STATE })
  },

  setQuery: (query) => {
    set({ query })
  },

  search: async () => {
    const query = get().query.trim()
    if (query === '') {
      return
    }
    set({ datasetsStatus: 'loading' })
    try {
      const datasets = await searchHfDatasets(query)
      set({ datasets, datasetsStatus: 'loaded' })
    } catch (error) {
      set({ datasets: [], datasetsStatus: 'error' })
      showToast('error', error instanceof Error ? error.message : 'Не удалось найти датасеты')
    }
  },

  selectDataset: async (datasetId) => {
    const [owner, ...rest] = datasetId.split('/')
    const name = rest.join('/')
    if (!owner || name === '') {
      return
    }
    set({ dataset: { owner, name }, step: 'tree', treePath: '', treeStatus: 'loading' })
    try {
      const treeEntries = await fetchHfTree(owner, name, '')
      set({ treeEntries, treeStatus: 'loaded' })
    } catch (error) {
      set({ treeStatus: 'error' })
      showToast(
        'error',
        error instanceof Error ? error.message : 'Не удалось загрузить дерево файлов'
      )
    }
  },

  navigateTree: async (path) => {
    const dataset = get().dataset
    if (!dataset) {
      return
    }
    set({ treePath: path, treeStatus: 'loading' })
    try {
      const treeEntries = await fetchHfTree(dataset.owner, dataset.name, path)
      set({ treeEntries, treeStatus: 'loaded' })
    } catch (error) {
      set({ treeStatus: 'error' })
      showToast(
        'error',
        error instanceof Error ? error.message : 'Не удалось загрузить дерево файлов'
      )
    }
  },

  backToSearch: () => {
    set({ step: 'search', dataset: null, treePath: '', treeEntries: [], selectedPaths: [] })
  },

  togglePath: (path) => {
    const selectedPaths = get().selectedPaths
    if (selectedPaths.includes(path)) {
      set({ selectedPaths: selectedPaths.filter((selected) => selected !== path) })
      return
    }
    if (selectedPaths.length >= MAX_IMPORT_FILES) {
      showToast('info', `За один импорт можно выбрать не более ${String(MAX_IMPORT_FILES)} файлов`)
      return
    }
    set({ selectedPaths: [...selectedPaths, path] })
  },

  startImport: async () => {
    const { dataset, selectedPaths, importing } = get()
    if (!dataset || selectedPaths.length === 0 || importing) {
      return
    }

    abortController = new AbortController()
    const progress: Record<string, FileProgress> = {}
    for (const path of selectedPaths) {
      progress[path] = { status: 'pending', bytes: 0, size: null }
    }
    set({ step: 'progress', progress, importing: true })

    try {
      const events = await startHfImport(
        dataset.owner,
        dataset.name,
        selectedPaths,
        abortController.signal
      )
      for await (const event of events) {
        if (event.type === 'import_done') {
          const totalRequested = selectedPaths.length
          set({ importing: false })
          void useSceneLibraryStore.getState().refresh()
          if (event.total === 0) {
            showToast('error', 'Ничего не импортировано')
          } else if (event.total === totalRequested) {
            showToast('success', `Импортировано файлов: ${String(event.total)}`)
          } else {
            showToast('info', `Импортировано ${String(event.total)} из ${String(totalRequested)}`)
          }
        } else {
          set((state) => ({ progress: applyEvent(state.progress, event) }))
        }
      }
      // Стрим завершился без import_done (обрыв) — снимаем индикатор.
      if (get().importing) {
        set({ importing: false })
        showToast('error', 'Соединение прервано до завершения импорта')
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        set({ importing: false })
        showToast('info', 'Импорт отменён')
        return
      }
      set((state) => {
        const progress = { ...state.progress }
        for (const [path, entry] of Object.entries(progress)) {
          if (entry.status === 'pending' || entry.status === 'loading') {
            progress[path] = {
              ...entry,
              status: 'error',
              message: 'Импорт прерван',
            }
          }
        }
        return { progress, importing: false }
      })
      showToast('error', error instanceof Error ? error.message : 'Не удалось выполнить импорт')
    } finally {
      abortController = null
    }
  },

  cancelImport: () => {
    abortController?.abort()
  },
}))
