import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useSceneLibraryStore } from '@/features/scene-library'
import { useToastStore } from '@/shared/ui/toast'

import type { HfDatasetSummary, HfTreeEntry, ImportEvent } from '../model/types'

const searchHfDatasets = vi.fn<(query: string, limit?: number) => Promise<HfDatasetSummary[]>>()
const fetchHfTree = vi.fn<(owner: string, name: string, path: string) => Promise<HfTreeEntry[]>>()
const startHfImport =
  vi.fn<
    (
      owner: string,
      dataset: string,
      paths: string[],
      signal: AbortSignal
    ) => Promise<AsyncGenerator<ImportEvent>>
  >()

vi.mock('../api/huggingface-api', () => ({
  searchHfDatasets: (query: string, limit?: number) => searchHfDatasets(query, limit),
  fetchHfTree: (owner: string, name: string, path: string) => fetchHfTree(owner, name, path),
  startHfImport: (owner: string, dataset: string, paths: string[], signal: AbortSignal) =>
    startHfImport(owner, dataset, paths, signal),
}))

import {
  MAX_IMPORT_FILES,
  useImportFromHuggingFaceStore,
} from '../model/import-from-huggingface-store'

async function* eventStream(events: ImportEvent[]): AsyncGenerator<ImportEvent> {
  await Promise.resolve()
  for (const event of events) {
    yield event
  }
}

function resetStores(): void {
  useImportFromHuggingFaceStore.getState().close()
  useToastStore.setState({ toasts: [] })
  useSceneLibraryStore.setState({ scenes: [], status: 'idle' })
}

describe('import-from-huggingface-store', () => {
  beforeEach(() => {
    resetStores()
    vi.clearAllMocks()
    useSceneLibraryStore.setState({
      refresh: vi.fn().mockResolvedValue(undefined),
    })
  })

  it('search заполняет датасеты и обрабатывает ошибку тостом', async () => {
    searchHfDatasets.mockResolvedValue([
      { id: 'acme/scans', author: 'acme', downloads: 1, tags: [], lastModified: null },
    ])
    const store = useImportFromHuggingFaceStore.getState()
    store.setQuery('  lidar ')
    await store.search()
    expect(useImportFromHuggingFaceStore.getState().datasets).toEqual([
      { id: 'acme/scans', author: 'acme', downloads: 1, tags: [], lastModified: null },
    ])
    expect(useImportFromHuggingFaceStore.getState().datasetsStatus).toBe('loaded')

    searchHfDatasets.mockRejectedValue(new Error('Не удалось найти датасеты на HuggingFace'))
    await useImportFromHuggingFaceStore.getState().search()
    expect(useImportFromHuggingFaceStore.getState().datasetsStatus).toBe('error')
    expect(useToastStore.getState().toasts.at(-1)?.kind).toBe('error')
  })

  it('selectDataset делит id на owner/name и грузит корень дерева', async () => {
    fetchHfTree.mockResolvedValue([
      { path: 'data', type: 'directory', size: null, importable: false },
    ])
    await useImportFromHuggingFaceStore.getState().selectDataset('acme/scans')

    const state = useImportFromHuggingFaceStore.getState()
    expect(fetchHfTree).toHaveBeenCalledWith('acme', 'scans', '')
    expect(state.step).toBe('tree')
    expect(state.treeEntries).toEqual([
      { path: 'data', type: 'directory', size: null, importable: false },
    ])
  })

  it('togglePath соблюдает лимит файлов', () => {
    const store = useImportFromHuggingFaceStore.getState()
    for (let index = 0; index < MAX_IMPORT_FILES; index += 1) {
      store.togglePath(`f${String(index)}.pcd`)
    }
    store.togglePath('extra.pcd')

    const state = useImportFromHuggingFaceStore.getState()
    expect(state.selectedPaths).toHaveLength(MAX_IMPORT_FILES)
    expect(state.selectedPaths).not.toContain('extra.pcd')

    store.togglePath('f0.pcd')
    expect(useImportFromHuggingFaceStore.getState().selectedPaths).not.toContain('f0.pcd')
  })

  it('startImport маппит события в прогресс и завершает тостом + refresh', async () => {
    fetchHfTree.mockResolvedValue([])
    await useImportFromHuggingFaceStore.getState().selectDataset('acme/scans')
    useImportFromHuggingFaceStore.getState().togglePath('data/scene.pcd')

    startHfImport.mockResolvedValue(
      eventStream([
        { type: 'file_started', filename: 'data/scene.pcd', size: 6 },
        { type: 'file_progress', filename: 'data/scene.pcd', bytes: 3 },
        { type: 'file_progress', filename: 'data/scene.pcd', bytes: 6 },
        { type: 'file_completed', filename: 'data/scene.pcd', sceneId: 7 },
        { type: 'import_done', total: 1 },
      ])
    )

    await useImportFromHuggingFaceStore.getState().startImport()

    const state = useImportFromHuggingFaceStore.getState()
    expect(state.progress['data/scene.pcd']).toMatchObject({
      status: 'done',
      bytes: 6,
      size: 6,
      sceneId: 7,
    })
    expect(state.importing).toBe(false)
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      kind: 'success',
      message: 'Импортировано файлов: 1',
    })
    expect(useSceneLibraryStore.getState().refresh).toHaveBeenCalled()
  })

  it('ошибка файла помечает строку, import_done отражает частичный успех', async () => {
    fetchHfTree.mockResolvedValue([])
    await useImportFromHuggingFaceStore.getState().selectDataset('acme/scans')
    const store = useImportFromHuggingFaceStore.getState()
    store.togglePath('bad.txt')
    store.togglePath('good.pcd')

    startHfImport.mockResolvedValue(
      eventStream([
        {
          type: 'error',
          filename: 'bad.txt',
          message: 'Неподдерживаемый формат файла',
        },
        { type: 'file_completed', filename: 'good.pcd', sceneId: 9 },
        { type: 'import_done', total: 1 },
      ])
    )

    await useImportFromHuggingFaceStore.getState().startImport()

    const state = useImportFromHuggingFaceStore.getState()
    expect(state.progress['bad.txt']).toMatchObject({
      status: 'error',
      message: 'Неподдерживаемый формат файла',
    })
    expect(state.progress['good.pcd']).toMatchObject({ status: 'done' })
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      kind: 'info',
      message: 'Импортировано 1 из 2',
    })
  })

  it('cancelImport прерывает стрим с тостом об отмене', async () => {
    fetchHfTree.mockResolvedValue([])
    await useImportFromHuggingFaceStore.getState().selectDataset('acme/scans')
    useImportFromHuggingFaceStore.getState().togglePath('data/scene.pcd')

    startHfImport.mockImplementation((_owner, _dataset, _paths, signal) =>
      Promise.resolve(
        (async function* (): AsyncGenerator<ImportEvent> {
          yield { type: 'file_started', filename: 'data/scene.pcd', size: 6 }
          await new Promise((_resolve, reject) => {
            if (signal.aborted) {
              reject(new DOMException('Aborted', 'AbortError'))
              return
            }
            signal.addEventListener(
              'abort',
              () => {
                reject(new DOMException('Aborted', 'AbortError'))
              },
              { once: true }
            )
          })
        })()
      )
    )

    const importPromise = useImportFromHuggingFaceStore.getState().startImport()
    await new Promise((resolve) => setTimeout(resolve, 0))
    useImportFromHuggingFaceStore.getState().cancelImport()
    await importPromise

    const state = useImportFromHuggingFaceStore.getState()
    expect(state.importing).toBe(false)
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      kind: 'info',
      message: 'Импорт отменён',
    })
  })

  it('close во время импорта сбрасывает состояние', async () => {
    fetchHfTree.mockResolvedValue([])
    await useImportFromHuggingFaceStore.getState().selectDataset('acme/scans')
    useImportFromHuggingFaceStore.getState().togglePath('data/scene.pcd')
    startHfImport.mockResolvedValue(eventStream([]))

    useImportFromHuggingFaceStore.setState({ isOpen: true })
    useImportFromHuggingFaceStore.getState().close()

    const state = useImportFromHuggingFaceStore.getState()
    expect(state.isOpen).toBe(false)
    expect(state.step).toBe('search')
    expect(state.selectedPaths).toEqual([])
  })
})
