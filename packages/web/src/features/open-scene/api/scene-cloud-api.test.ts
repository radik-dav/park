import { describe, expect, it, vi } from 'vitest'

import { apiFetch } from '@/shared/api'

import { fetchSceneCloudFile } from './scene-cloud-api'

vi.mock('@/shared/api', () => ({ apiFetch: vi.fn() }))

describe('fetchSceneCloudFile', () => {
  it('сообщает нейтральную ошибку для файла любого типа сцены', async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(null, { status: 500 }))

    await expect(fetchSceneCloudFile(1, 'scene.png')).rejects.toThrow(
      'Не удалось загрузить файл сцены'
    )
  })
})
