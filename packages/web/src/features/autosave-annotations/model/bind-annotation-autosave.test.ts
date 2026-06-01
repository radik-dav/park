import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import { describe, expect, it, vi } from 'vitest'

import { buildAnnotationStorageKey } from './annotation-storage'
import { bindAnnotationAutosave } from './bind-annotation-autosave'

const sampleCuboid: CuboidAnnotation = {
  id: 'c-1',
  className: 'Тест',
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
}

describe('bindAnnotationAutosave', () => {
  it('сохраняет в localStorage при изменении cuboids', async () => {
    const map = new Map<string, string>()
    const storage: Storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value)
      },
      removeItem: () => undefined,
      clear: () => {
        map.clear()
      },
      key: () => null,
      length: 0,
    }

    let cuboids: CuboidAnnotation[] = []
    const listeners = new Set<() => void>()
    const onUnsaved = vi.fn()
    const onSaved = vi.fn()

    const unbind = bindAnnotationAutosave({
      getFileName: () => 'scene.pcd',
      getCuboids: () => cuboids,
      subscribeCuboids: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      storage,
      onUnsaved,
      onSaved,
    })

    cuboids = [sampleCuboid]
    listeners.forEach((listener) => {
      listener()
    })

    expect(onUnsaved).toHaveBeenCalledTimes(1)
    expect(map.has(buildAnnotationStorageKey('scene.pcd'))).toBe(true)

    await new Promise<void>((resolve) => {
      queueMicrotask(() => {
        resolve()
      })
    })
    expect(onSaved).toHaveBeenCalledTimes(1)

    unbind()
  })

  it('не сохраняет без имени файла сцены', () => {
    const map = new Map<string, string>()
    const storage: Storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value)
      },
      removeItem: () => undefined,
      clear: () => undefined,
      key: () => null,
      length: 0,
    }

    const listeners = new Set<() => void>()

    bindAnnotationAutosave({
      getFileName: () => null,
      getCuboids: () => [sampleCuboid],
      subscribeCuboids: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      storage,
      onUnsaved: vi.fn(),
      onSaved: vi.fn(),
    })

    listeners.forEach((listener) => {
      listener()
    })

    expect(map.size).toBe(0)
  })
})
