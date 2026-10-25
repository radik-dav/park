import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useSceneLibraryStore, type SceneSummary } from '@/features/scene-library'

import { SceneLibraryPage } from './scene-library-page'

const fetchScenesMock = vi.fn<() => Promise<SceneSummary[]>>()

vi.mock('@/features/scene-library/api/scenes-api', () => ({
  fetchScenes: () => fetchScenesMock(),
  deleteSceneRequest: vi.fn<(id: number) => Promise<void>>().mockResolvedValue(undefined),
}))

const SCENE: SceneSummary = {
  id: 1,
  sceneKey: 'demo.pcd',
  fileName: 'demo.pcd',
  format: 'pcd',
  kind: 'point_cloud',
  source: 'local-file',
  objectCount: 4,
  status: 'in_review',
  updatedAt: new Date().toISOString(),
}

describe('SceneLibraryPage', () => {
  beforeEach(() => {
    fetchScenesMock.mockReset()
    fetchScenesMock.mockResolvedValue([])
    useSceneLibraryStore.setState({ scenes: [], status: 'idle' })
  })

  it('рендерит строки сцен с именем, форматом и числом объектов', () => {
    useSceneLibraryStore.setState({ scenes: [SCENE], status: 'loaded' })

    render(<SceneLibraryPage onPickFile={vi.fn()} onOpenHfScene={vi.fn()} />)

    expect(screen.getByText('demo.pcd')).toBeInTheDocument()
    expect(screen.getByText(/PCD · объектов: 4/)).toBeInTheDocument()
    expect(screen.getByTestId('scene-status-badge')).toHaveTextContent('На ревью')
    expect(screen.getByRole('button', { name: 'Открыть сцену demo.pcd' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Удалить сцену demo.pcd' })).toBeInTheDocument()
  })

  it('показывает пустое состояние без сцен', () => {
    useSceneLibraryStore.setState({ scenes: [], status: 'loaded' })

    render(<SceneLibraryPage onPickFile={vi.fn()} onOpenHfScene={vi.fn()} />)

    expect(screen.getByText('Нет размеченных сцен')).toBeInTheDocument()
  })

  it('кнопка «Выбрать файл» вызывает onPickFile', () => {
    const onPickFile = vi.fn()
    useSceneLibraryStore.setState({ scenes: [SCENE], status: 'loaded' })

    render(<SceneLibraryPage onPickFile={onPickFile} onOpenHfScene={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: /Выбрать файл/ }))

    expect(onPickFile).toHaveBeenCalled()
  })

  it('при ошибке показывает состояние ошибки и «Повторить» перезагружает список', async () => {
    useSceneLibraryStore.setState({ scenes: [], status: 'error' })

    render(<SceneLibraryPage onPickFile={vi.fn()} onOpenHfScene={vi.fn()} />)

    expect(screen.getByText('Не удалось загрузить список сцен')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))

    await waitFor(() => {
      expect(fetchScenesMock).toHaveBeenCalledTimes(1)
    })
  })
})
