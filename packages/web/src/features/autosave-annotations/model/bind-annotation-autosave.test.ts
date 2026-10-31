import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import { describe, expect, it, vi } from 'vitest'

import { bindAnnotationAutosave } from './bind-annotation-autosave'

const sampleCuboid: CuboidAnnotation = {
  id: 'c-1',
  classId: 'Тест',
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

describe('bindAnnotationAutosave', () => {
  it('вызывает async persist при изменении cuboids', async () => {
    let cuboids: CuboidAnnotation[] = []
    const listeners = new Set<() => void>()
    const onUnsaved = vi.fn()
    const onSaved = vi.fn()
    const persistAnnotations = vi.fn().mockResolvedValue(undefined)

    const unbind = bindAnnotationAutosave({
      getFileName: () => 'scene.pcd',
      getSnapshot: () => cuboids,
      subscribeSnapshot: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      persistAnnotations,
      onUnsaved,
      onSaved,
    })

    cuboids = [sampleCuboid]
    listeners.forEach((listener) => {
      listener()
    })

    expect(onUnsaved).toHaveBeenCalledTimes(1)
    expect(persistAnnotations).toHaveBeenCalledWith('scene.pcd', [sampleCuboid])

    await flushMicrotasks()
    expect(onSaved).toHaveBeenCalledTimes(1)

    unbind()
  })

  it('вызывает onError при неудачном persist и не падает', async () => {
    let cuboids: CuboidAnnotation[] = []
    const listeners = new Set<() => void>()
    const onError = vi.fn()
    const onSaved = vi.fn()
    const persistAnnotations = vi.fn().mockRejectedValue(new Error('network down'))

    const unbind = bindAnnotationAutosave({
      getFileName: () => 'scene.pcd',
      getSnapshot: () => cuboids,
      subscribeSnapshot: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      persistAnnotations,
      onUnsaved: vi.fn(),
      onSaved,
      onError,
    })

    cuboids = [sampleCuboid]
    listeners.forEach((listener) => {
      listener()
    })

    await flushMicrotasks()

    expect(onError).toHaveBeenCalledTimes(1)
    expect(onSaved).not.toHaveBeenCalled()

    unbind()
  })

  it('не сохраняет без имени файла сцены', () => {
    const listeners = new Set<() => void>()
    const persistAnnotations = vi.fn().mockResolvedValue(undefined)

    bindAnnotationAutosave({
      getFileName: () => null,
      getSnapshot: () => [sampleCuboid],
      subscribeSnapshot: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      persistAnnotations,
      onUnsaved: vi.fn(),
      onSaved: vi.fn(),
    })

    listeners.forEach((listener) => {
      listener()
    })

    expect(persistAnnotations).not.toHaveBeenCalled()
  })

  it('сохраняет generic image snapshot и игнорирует новый reference с тем же JSON', async () => {
    let snapshot = { objects: [] as readonly string[], tags: [] as readonly string[] }
    const listeners = new Set<() => void>()
    const persistAnnotations = vi.fn().mockResolvedValue(undefined)

    bindAnnotationAutosave({
      getFileName: () => 'scene.png',
      getSnapshot: () => snapshot,
      subscribeSnapshot: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      persistAnnotations,
      onUnsaved: vi.fn(),
      onSaved: vi.fn(),
    })

    listeners.forEach((listener) => {
      listener()
    })
    expect(persistAnnotations).not.toHaveBeenCalled()

    snapshot = { ...snapshot }
    listeners.forEach((listener) => {
      listener()
    })
    expect(persistAnnotations).not.toHaveBeenCalled()

    snapshot = { objects: ['rect'], tags: ['road'] }
    listeners.forEach((listener) => {
      listener()
    })
    expect(persistAnnotations).toHaveBeenCalledWith('scene.png', snapshot)
    await flushMicrotasks()
  })
})
