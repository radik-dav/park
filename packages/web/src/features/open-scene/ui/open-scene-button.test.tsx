import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SceneSummary } from '@/features/scene-library'

import { useExpectedSceneFileStore } from '../model/expected-scene-file-store'
import { OpenSceneButton } from './open-scene-button'

const SCENE: SceneSummary = {
  id: 3,
  sceneKey: 'warehouse.pcd',
  fileName: 'warehouse.pcd',
  format: 'pcd',
  source: 'local-file',
  objectCount: 5,
  updatedAt: '2026-10-13T10:00:00Z',
}

describe('OpenSceneButton', () => {
  beforeEach(() => {
    useExpectedSceneFileStore.setState({ expectedFileName: null })
  })

  it('клик фиксирует ожидаемое имя файла и вызывает onPickFile', () => {
    const onPickFile = vi.fn()
    render(<OpenSceneButton scene={SCENE} onPickFile={onPickFile} />)

    fireEvent.click(screen.getByRole('button', { name: 'Открыть сцену warehouse.pcd' }))

    expect(useExpectedSceneFileStore.getState().expectedFileName).toBe('warehouse.pcd')
    expect(onPickFile).toHaveBeenCalledTimes(1)
  })
})
