import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api/scenes-api', () => ({
  fetchScenes: vi.fn(),
}))

import { fetchScenes } from '../api/scenes-api'
import { useSceneLibraryStore } from './scene-library-store'
import type { SceneSummary } from './scene-summary'

const sampleScene: SceneSummary = {
  id: 1,
  sceneKey: 'demo.pcd',
  fileName: 'demo.pcd',
  format: 'pcd',
  kind: 'point_cloud',
  source: 'local-file',
  objectCount: 2,
  status: 'approved',
  updatedAt: '2026-10-13T12:00:00+00:00',
}

describe('useSceneLibraryStore', () => {
  beforeEach(() => {
    vi.mocked(fetchScenes).mockReset()
    useSceneLibraryStore.setState({ scenes: [], status: 'idle' })
  })

  it('загружает список сцен', async () => {
    vi.mocked(fetchScenes).mockResolvedValue([sampleScene])

    await useSceneLibraryStore.getState().refresh()

    expect(useSceneLibraryStore.getState().status).toBe('loaded')
    expect(useSceneLibraryStore.getState().scenes).toEqual([sampleScene])
  })

  it('переводит стор в error при сбое API', async () => {
    vi.mocked(fetchScenes).mockRejectedValue(new Error('network'))

    await useSceneLibraryStore.getState().refresh()

    expect(useSceneLibraryStore.getState().status).toBe('error')
    expect(useSceneLibraryStore.getState().scenes).toEqual([])
  })
})
