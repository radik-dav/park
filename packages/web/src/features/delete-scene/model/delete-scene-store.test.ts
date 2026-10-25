import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SceneSummary } from '@/features/scene-library'
import { useToastStore } from '@/shared/ui/toast'

import { useDeleteSceneStore } from './delete-scene-store'

const deleteSceneRequestMock = vi.fn<(id: number) => Promise<void>>()

vi.mock('../api/delete-scene', () => ({
  deleteSceneRequest: (id: number) => deleteSceneRequestMock(id),
}))

const SCENE: SceneSummary = {
  id: 7,
  sceneKey: 'demo.pcd',
  fileName: 'demo.pcd',
  format: 'pcd',
  kind: 'point_cloud',
  source: 'local-file',
  objectCount: 3,
  status: 'draft',
  updatedAt: '2026-10-13T10:00:00Z',
}

describe('useDeleteSceneStore', () => {
  beforeEach(() => {
    deleteSceneRequestMock.mockReset()
    useDeleteSceneStore.setState({ pendingScene: null, isDeleting: false })
  })

  it('requestDelete ставит pendingScene, cancelDelete сбрасывает', () => {
    useDeleteSceneStore.getState().requestDelete(SCENE)
    expect(useDeleteSceneStore.getState().pendingScene).toEqual(SCENE)

    useDeleteSceneStore.getState().cancelDelete()
    expect(useDeleteSceneStore.getState().pendingScene).toBeNull()
  })

  it('confirmDelete удаляет сцену, показывает success и закрывает диалог', async () => {
    deleteSceneRequestMock.mockResolvedValue(undefined)
    useDeleteSceneStore.getState().requestDelete(SCENE)

    await useDeleteSceneStore.getState().confirmDelete()

    expect(deleteSceneRequestMock).toHaveBeenCalledTimes(1)
    expect(deleteSceneRequestMock).toHaveBeenCalledWith(7)
    expect(useDeleteSceneStore.getState().pendingScene).toBeNull()
    expect(useDeleteSceneStore.getState().isDeleting).toBe(false)
    expect(
      useToastStore.getState().toasts.some((toast) => toast.message === 'Сцена demo.pcd удалена')
    ).toBe(true)
  })

  it('confirmDelete при ошибке показывает error и не сбрасывает pendingScene', async () => {
    deleteSceneRequestMock.mockRejectedValue(new Error('network'))
    useDeleteSceneStore.getState().requestDelete(SCENE)

    await useDeleteSceneStore.getState().confirmDelete()

    expect(deleteSceneRequestMock).toHaveBeenCalledTimes(1)
    expect(useDeleteSceneStore.getState().pendingScene).toEqual(SCENE)
    expect(useDeleteSceneStore.getState().isDeleting).toBe(false)
    expect(
      useToastStore.getState().toasts.some((toast) => toast.message === 'Не удалось удалить сцену')
    ).toBe(true)
  })

  it('confirmDelete без pendingScene ничего не делает', async () => {
    await useDeleteSceneStore.getState().confirmDelete()

    expect(deleteSceneRequestMock).not.toHaveBeenCalled()
  })
})
