import type { CuboidAnnotation } from '@/entities/cuboid-annotation'

export interface BindAnnotationAutosaveOptions {
  getFileName: () => string | null
  getCuboids: () => readonly CuboidAnnotation[]
  subscribeCuboids: (listener: () => void) => () => void
  persistAnnotations: (fileName: string, cuboids: readonly CuboidAnnotation[]) => Promise<void>
  onUnsaved: () => void
  onSaved: () => void
  /** Вызывается при неудачной попытке сохранения (например, backend недоступен). */
  onError?: (() => void) | undefined
  shouldSkipPersist?: () => boolean
}

export function bindAnnotationAutosave(options: BindAnnotationAutosaveOptions): () => void {
  let previousSerialized = serializeCuboids(options.getCuboids())
  let isPersisting = false
  let latestRevision = 0
  let queuedPersist: {
    fileName: string
    cuboids: readonly CuboidAnnotation[]
    revision: number
  } | null = null

  const flushPersistQueue = (): void => {
    if (isPersisting || queuedPersist === null) {
      return
    }

    const nextPersist = queuedPersist
    queuedPersist = null
    isPersisting = true

    void options
      .persistAnnotations(nextPersist.fileName, nextPersist.cuboids)
      .then(() => {
        if (nextPersist.revision === latestRevision) {
          options.onSaved()
        }
      })
      .catch(() => {
        // статус остаётся unsaved, чтобы пользователь видел, что синхронизация не завершилась
        options.onError?.()
      })
      .finally(() => {
        isPersisting = false
        flushPersistQueue()
      })
  }

  return options.subscribeCuboids(() => {
    const fileName = options.getFileName()
    const cuboids = options.getCuboids()
    const nextSerialized = serializeCuboids(cuboids)

    if (options.shouldSkipPersist?.() === true || nextSerialized === previousSerialized) {
      previousSerialized = nextSerialized
      return
    }

    previousSerialized = nextSerialized
    if (fileName === null) {
      return
    }

    latestRevision += 1
    options.onUnsaved()
    queuedPersist = {
      fileName,
      cuboids,
      revision: latestRevision,
    }
    flushPersistQueue()
  })
}

function serializeCuboids(cuboids: readonly CuboidAnnotation[]): string {
  return JSON.stringify(cuboids)
}
