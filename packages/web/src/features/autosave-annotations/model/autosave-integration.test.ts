import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  isAnnotationAutosaveSuppressed,
  runWithAnnotationAutosaveSuppressed,
} from './annotation-autosave-guard'
import { bindAnnotationAutosave } from './bind-annotation-autosave'
import { useAnnotationSaveStatusStore } from './use-annotation-save-status-store'

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

interface Deferred {
  resolve: () => void
  promise: Promise<void>
}

function createDeferred(): Deferred {
  let resolve!: () => void
  const promise = new Promise<void>((innerResolve) => {
    resolve = innerResolve
  })

  return { resolve, promise }
}

describe('autosave integration', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
    useAnnotationSaveStatusStore.getState().reset()
  })

  it('autosave вызывает async persist после редактирования', async () => {
    const persistAnnotations = vi.fn().mockResolvedValue(undefined)
    const unbind = bindAnnotationAutosave({
      getFileName: () => 'edit.pcd',
      getCuboids: () => useCuboidAnnotationStore.getState().cuboids,
      subscribeCuboids: (listener) =>
        useCuboidAnnotationStore.subscribe((state, previousState) => {
          if (state.cuboids !== previousState.cuboids) {
            listener()
          }
        }),
      persistAnnotations,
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

    await flushMicrotasks()

    expect(persistAnnotations).toHaveBeenCalledTimes(1)
    expect(persistAnnotations).toHaveBeenCalledWith('edit.pcd', [
      expect.objectContaining({ className: 'Автосохранено' }),
    ])
    expect(useAnnotationSaveStatusStore.getState().status).toBe('saved')
    unbind()
  })

  it('autosave не сохраняет изменения во время suppressed restore', async () => {
    const persistAnnotations = vi.fn().mockResolvedValue(undefined)
    const unbind = bindAnnotationAutosave({
      getFileName: () => 'reload.pcd',
      getCuboids: () => useCuboidAnnotationStore.getState().cuboids,
      subscribeCuboids: (listener) =>
        useCuboidAnnotationStore.subscribe((state, previousState) => {
          if (state.cuboids !== previousState.cuboids) {
            listener()
          }
        }),
      persistAnnotations,
      onUnsaved: () => {
        useAnnotationSaveStatusStore.getState().markUnsaved()
      },
      onSaved: () => {
        useAnnotationSaveStatusStore.getState().markSaved()
      },
      shouldSkipPersist: () => isAnnotationAutosaveSuppressed(),
    })

    runWithAnnotationAutosaveSuppressed(() => {
      useCuboidAnnotationStore.getState().replaceCuboids([
        {
          id: 'persisted-1',
          className: 'После перезагрузки',
          position: [3, 2, 1],
          rotation: [0, 0, 0],
          scale: [1, 2, 3],
        },
      ])
    })

    await flushMicrotasks()

    expect(persistAnnotations).not.toHaveBeenCalled()
    expect(useCuboidAnnotationStore.getState().cuboids[0]?.className).toBe('После перезагрузки')
    unbind()
  })

  it('autosave не сохраняет без имени текущей сцены', async () => {
    const persistAnnotations = vi.fn().mockResolvedValue(undefined)
    const unbind = bindAnnotationAutosave({
      getFileName: () => null,
      getCuboids: () => useCuboidAnnotationStore.getState().cuboids,
      subscribeCuboids: (listener) =>
        useCuboidAnnotationStore.subscribe((state, previousState) => {
          if (state.cuboids !== previousState.cuboids) {
            listener()
          }
        }),
      persistAnnotations,
      onUnsaved: () => {
        useAnnotationSaveStatusStore.getState().markUnsaved()
      },
      onSaved: () => {
        useAnnotationSaveStatusStore.getState().markSaved()
      },
    })

    useCuboidAnnotationStore.getState().addCuboid({
      className: 'A',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    await flushMicrotasks()

    expect(persistAnnotations).not.toHaveBeenCalled()
    expect(useAnnotationSaveStatusStore.getState().status).toBe('idle')
    unbind()
  })

  it('не помечает saved по завершению устаревшего persist, если уже есть новая правка', async () => {
    const firstPersist = createDeferred()
    const secondPersist = createDeferred()
    const persistAnnotations = vi
      .fn<(_: string, _cuboids: readonly unknown[]) => Promise<void>>()
      .mockImplementationOnce(() => firstPersist.promise)
      .mockImplementationOnce(() => secondPersist.promise)

    const unbind = bindAnnotationAutosave({
      getFileName: () => 'race.pcd',
      getCuboids: () => useCuboidAnnotationStore.getState().cuboids,
      subscribeCuboids: (listener) =>
        useCuboidAnnotationStore.subscribe((state, previousState) => {
          if (state.cuboids !== previousState.cuboids) {
            listener()
          }
        }),
      persistAnnotations,
      onUnsaved: () => {
        useAnnotationSaveStatusStore.getState().markUnsaved()
      },
      onSaved: () => {
        useAnnotationSaveStatusStore.getState().markSaved()
      },
    })

    useCuboidAnnotationStore.getState().addCuboid({
      className: 'Первая правка',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    await flushMicrotasks()

    const firstCuboidId = useCuboidAnnotationStore.getState().cuboids[0]?.id
    if (firstCuboidId === undefined) {
      throw new Error('Ожидался cuboid после первой правки')
    }

    useCuboidAnnotationStore.getState().updateCuboidClass(firstCuboidId, 'Вторая правка')
    await flushMicrotasks()

    expect(useAnnotationSaveStatusStore.getState().status).toBe('unsaved')
    expect(persistAnnotations).toHaveBeenCalledTimes(1)

    firstPersist.resolve()
    await flushMicrotasks()

    expect(persistAnnotations).toHaveBeenCalledTimes(2)
    expect(useAnnotationSaveStatusStore.getState().status).toBe('unsaved')

    secondPersist.resolve()
    await flushMicrotasks()

    expect(useAnnotationSaveStatusStore.getState().status).toBe('saved')
    unbind()
  })
})
