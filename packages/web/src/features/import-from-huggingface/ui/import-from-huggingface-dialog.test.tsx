import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

import { useImportFromHuggingFaceStore } from '../model/import-from-huggingface-store'
import { ImportFromHuggingFaceDialog } from './import-from-huggingface-dialog'

async function* toStream(events: ImportEvent[]): AsyncGenerator<ImportEvent> {
  await Promise.resolve()
  for (const event of events) {
    yield event
  }
}

describe('ImportFromHuggingFaceDialog', () => {
  beforeEach(() => {
    useImportFromHuggingFaceStore.getState().close()
    useToastStore.setState({ toasts: [] })
    useSceneLibraryStore.setState({
      scenes: [],
      status: 'idle',
      refresh: vi.fn().mockResolvedValue(undefined),
    })
    vi.clearAllMocks()
  })

  it('happy path: поиск → дерево → выбор → прогресс → «Открыть»', async () => {
    const onOpenScene = vi.fn()
    searchHfDatasets.mockResolvedValue([
      { id: 'acme/scans', author: 'acme', downloads: 5, tags: ['lidar'], lastModified: null },
    ])
    fetchHfTree.mockResolvedValue([
      { path: 'data/scene.pcd', type: 'file', size: 6, importable: true },
      { path: 'README.md', type: 'file', size: 10, importable: false },
    ])
    startHfImport.mockResolvedValue(
      toStream([
        { type: 'file_started', filename: 'data/scene.pcd', size: 6 },
        { type: 'file_progress', filename: 'data/scene.pcd', bytes: 6 },
        { type: 'file_completed', filename: 'data/scene.pcd', sceneId: 42 },
        { type: 'import_done', total: 1 },
      ])
    )

    render(<ImportFromHuggingFaceDialog onOpenScene={onOpenScene} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // Открытие → шаг поиска.
    act(() => {
      useImportFromHuggingFaceStore.getState().open()
    })
    const dialog = await screen.findByRole('dialog')

    fireEvent.change(screen.getByLabelText('Поиск датасетов HuggingFace'), {
      target: { value: 'lidar' },
    })
    fireEvent.click(await screen.findByText('acme/scans', {}, { timeout: 1000 }))

    // Шаг дерева: README недоступен, scene.pcd выбираем.
    const sceneCheckbox = await screen.findByLabelText('Выбрать scene.pcd')
    expect(screen.getByLabelText('Выбрать README.md')).toBeDisabled()
    fireEvent.click(sceneCheckbox)
    fireEvent.click(screen.getByRole('button', { name: /Импортировать \(1\)/ }))

    // Шаг прогресса: дожидаемся завершения и кнопки «Открыть».
    const openButton = await screen.findByRole('button', { name: 'Открыть' })
    await waitFor(() => {
      expect(useImportFromHuggingFaceStore.getState().importing).toBe(false)
    })
    expect(useSceneLibraryStore.getState().refresh).toHaveBeenCalled()

    fireEvent.click(openButton)
    expect(onOpenScene).toHaveBeenCalledWith({
      id: 42,
      sceneKey: 'huggingface/acme/scans/data/scene.pcd',
      fileName: 'scene.pcd',
      kind: 'point_cloud',
    })
    // После «Открыть» диалог закрывается.
    expect(dialog).not.toBeInTheDocument()
  })

  it('на шаге прогресса клик по подложке не закрывает диалог', async () => {
    fetchHfTree.mockResolvedValue([
      { path: 'data/scene.pcd', type: 'file', size: 6, importable: true },
    ])
    startHfImport.mockResolvedValue(toStream([]))
    await useImportFromHuggingFaceStore.getState().selectDataset('acme/scans')
    useImportFromHuggingFaceStore.getState().togglePath('data/scene.pcd')

    render(<ImportFromHuggingFaceDialog onOpenScene={vi.fn()} />)
    act(() => {
      useImportFromHuggingFaceStore.setState({ isOpen: true, step: 'progress' })
    })

    const overlay = screen.getByRole('dialog')
    fireEvent.click(overlay)

    expect(useImportFromHuggingFaceStore.getState().isOpen).toBe(true)
  })
})
