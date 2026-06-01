import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { beforeEach, describe, expect, it } from 'vitest'

import { loadAnnotationsFromStorage, saveAnnotationsToStorage } from './annotation-storage'
import { bindAnnotationAutosave } from './bind-annotation-autosave'
import { runWithAnnotationAutosaveSuppressed } from './annotation-autosave-guard'
import { restoreSceneAnnotationsFromStorage } from './restore-scene-annotations'
import { useAnnotationSaveStatusStore } from './use-annotation-save-status-store'

describe('autosave integration', () => {
  let storage: Storage

  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
    useAnnotationSaveStatusStore.getState().reset()

    const map = new Map<string, string>()
    storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value)
      },
      removeItem: (key: string) => {
        map.delete(key)
      },
      clear: () => {
        map.clear()
      },
      key: () => null,
      length: 0,
    }
  })

  it('autosave сохраняет cuboid в localStorage после редактирования', async () => {
    const unbind = bindAnnotationAutosave({
      getFileName: () => 'edit.pcd',
      getCuboids: () => useCuboidAnnotationStore.getState().cuboids,
      subscribeCuboids: (listener) =>
        useCuboidAnnotationStore.subscribe((state, previousState) => {
          if (state.cuboids !== previousState.cuboids) {
            listener()
          }
        }),
      storage,
      onUnsaved: () => {
        useAnnotationSaveStatusStore.getState().markUnsaved()
      },
      onSaved: () => {
        useAnnotationSaveStatusStore.getState().markSaved()
      },
    })

    useCuboidAnnotationStore.getState().addCuboid({
      className: 'Автосохранено',
      position: [3, 2, 1],
      rotation: [0, 0, 0],
      scale: [1, 2, 3],
    })

    await new Promise<void>((resolve) => {
      queueMicrotask(() => {
        resolve()
      })
    })

    expect(loadAnnotationsFromStorage('edit.pcd', storage)?.[0]?.className).toBe('Автосохранено')
    unbind()
  })

  it('после перезагрузки страницы аннотации восстанавливаются при открытии той же сцены', () => {
    saveAnnotationsToStorage(
      'reload.pcd',
      [
        {
          id: 'persisted-1',
          className: 'После перезагрузки',
          position: [3, 2, 1],
          rotation: [0, 0, 0],
          scale: [1, 2, 3],
        },
      ],
      storage
    )

    runWithAnnotationAutosaveSuppressed(() => {
      useCuboidAnnotationStore.getState().clearAll()
    })
    expect(restoreSceneAnnotationsFromStorage('reload.pcd', storage)).toBe(true)

    expect(useCuboidAnnotationStore.getState().cuboids[0]?.className).toBe('После перезагрузки')
    expect(useAnnotationSaveStatusStore.getState().status).toBe('saved')
  })

  it('autosave не перезаписывает ключ другой сцены', () => {
    saveAnnotationsToStorage(
      'only-a.pcd',
      [
        {
          id: 'a-1',
          className: 'A',
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
        },
      ],
      storage
    )

    useCuboidAnnotationStore.getState().clearAll()
    restoreSceneAnnotationsFromStorage('only-b.pcd', storage)

    expect(loadAnnotationsFromStorage('only-a.pcd', storage)).toHaveLength(1)
    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
  })
})
