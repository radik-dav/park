import type { CuboidAnnotation } from '@/entities/cuboid-annotation'

import { saveAnnotationsToStorage } from './annotation-storage'

export interface BindAnnotationAutosaveOptions {
  getFileName: () => string | null
  getCuboids: () => readonly CuboidAnnotation[]
  subscribeCuboids: (listener: () => void) => () => void
  storage?: Storage
  onUnsaved: () => void
  onSaved: () => void
  shouldSkipPersist?: () => boolean
}

export function bindAnnotationAutosave(options: BindAnnotationAutosaveOptions): () => void {
  const {
    getFileName,
    getCuboids,
    subscribeCuboids,
    storage,
    onUnsaved,
    onSaved,
    shouldSkipPersist,
  } = options

  let previousSerialized = serializeCuboids(getCuboids())

  return subscribeCuboids(() => {
    if (shouldSkipPersist?.() === true) {
      previousSerialized = serializeCuboids(getCuboids())
      return
    }

    const fileName = getFileName()
    const cuboids = getCuboids()
    const nextSerialized = serializeCuboids(cuboids)
    if (nextSerialized === previousSerialized) {
      return
    }
    previousSerialized = nextSerialized

    if (fileName === null) {
      return
    }

    onUnsaved()
    saveAnnotationsToStorage(fileName, cuboids, storage)
    queueMicrotask(() => {
      onSaved()
    })
  })
}

function serializeCuboids(cuboids: readonly CuboidAnnotation[]): string {
  return JSON.stringify(cuboids)
}
