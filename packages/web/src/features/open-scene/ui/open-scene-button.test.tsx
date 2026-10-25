import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SceneSummary } from '@/features/scene-library'

import { useExpectedSceneFileStore } from '../model/expected-scene-file-store'
import { OpenSceneButton } from './open-scene-button'

const LOCAL_SCENE: SceneSummary = {
  id: 1,
  sceneKey: 'demo.pcd',
  fileName: 'demo.pcd',
  format: 'pcd',
  kind: 'point_cloud',
  source: 'local-file',
  objectCount: 0,
  status: 'draft',
  updatedAt: new Date().toISOString(),
}

const HF_SCENE: SceneSummary = {
  id: 2,
  sceneKey: 'huggingface/acme/scans/data/scene.pcd',
  fileName: 'scene.pcd',
  format: 'pcd',
  kind: 'point_cloud',
  source: 'huggingface',
  objectCount: 0,
  status: 'in_review',
  updatedAt: new Date().toISOString(),
}

describe('OpenSceneButton', () => {
  beforeEach(() => {
    useExpectedSceneFileStore.setState({ expectedFileName: null })
  })

  it('local-file: просит выбрать локальный файл', () => {
    const onPickFile = vi.fn()
    const onOpenHfScene = vi.fn()
    render(
      <OpenSceneButton scene={LOCAL_SCENE} onPickFile={onPickFile} onOpenHfScene={onOpenHfScene} />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Открыть сцену demo.pcd' }))

    expect(onPickFile).toHaveBeenCalled()
    expect(onOpenHfScene).not.toHaveBeenCalled()
    expect(useExpectedSceneFileStore.getState().expectedFileName).toBe('demo.pcd')
  })

  it('huggingface: открывает сцену с backend без выбора файла', () => {
    const onPickFile = vi.fn()
    const onOpenHfScene = vi.fn()
    render(
      <OpenSceneButton scene={HF_SCENE} onPickFile={onPickFile} onOpenHfScene={onOpenHfScene} />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Открыть сцену scene.pcd' }))

    expect(onOpenHfScene).toHaveBeenCalledWith({
      id: 2,
      sceneKey: 'huggingface/acme/scans/data/scene.pcd',
      fileName: 'scene.pcd',
      kind: 'point_cloud',
    })
    expect(onPickFile).not.toHaveBeenCalled()
    expect(useExpectedSceneFileStore.getState().expectedFileName).toBeNull()
  })
})
