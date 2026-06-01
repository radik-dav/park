import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import { beforeEach, describe, expect, it } from 'vitest'

import {
  buildAnnotationStorageKey,
  loadAnnotationsFromStorage,
  saveAnnotationsToStorage,
} from './annotation-storage'

const sampleCuboid: CuboidAnnotation = {
  id: 'cuboid-1',
  className: 'Авто',
  position: [1, 2, 3],
  rotation: [0, 0, 0.5],
  scale: [4, 2, 1.5],
}

describe('annotation-storage', () => {
  let storage: Storage

  beforeEach(() => {
    storage = {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
      clear: () => undefined,
      key: () => null,
      length: 0,
    }
    const map = new Map<string, string>()
    storage.getItem = (key: string) => map.get(key) ?? null
    storage.setItem = (key: string, value: string) => {
      map.set(key, value)
    }
    storage.removeItem = (key: string) => {
      map.delete(key)
    }
    storage.clear = () => {
      map.clear()
    }
    Object.defineProperty(storage, 'length', {
      get: () => map.size,
    })
  })

  it('строит ключ по имени файла сцены', () => {
    expect(buildAnnotationStorageKey('scan.ply')).toBe('pca:annotations:v1:scan.ply')
  })

  it('сохраняет и загружает cuboid-аннотации', () => {
    saveAnnotationsToStorage('demo.pcd', [sampleCuboid], storage)

    const loaded = loadAnnotationsFromStorage('demo.pcd', storage)
    expect(loaded).toEqual([sampleCuboid])
  })

  it('возвращает null если для файла нет сохранения', () => {
    expect(loadAnnotationsFromStorage('missing.ply', storage)).toBeNull()
  })

  it('не смешивает аннотации разных файлов сцены', () => {
    saveAnnotationsToStorage('a.pcd', [sampleCuboid], storage)
    saveAnnotationsToStorage(
      'b.pcd',
      [{ ...sampleCuboid, id: 'cuboid-2', className: 'Другое' }],
      storage
    )

    expect(loadAnnotationsFromStorage('a.pcd', storage)?.[0]?.className).toBe('Авто')
    expect(loadAnnotationsFromStorage('b.pcd', storage)?.[0]?.className).toBe('Другое')
  })

  it('возвращает null при повреждённом JSON', () => {
    storage.setItem(buildAnnotationStorageKey('bad.pcd'), '{not-json')
    expect(loadAnnotationsFromStorage('bad.pcd', storage)).toBeNull()
  })
})
