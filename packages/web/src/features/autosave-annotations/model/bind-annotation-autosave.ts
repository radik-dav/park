export interface BindAnnotationAutosaveOptions<T> {
  readonly getFileName: () => string | null
  readonly getSnapshot: () => T
  readonly subscribeSnapshot: (listener: () => void) => () => void
  readonly persistAnnotations: (fileName: string, snapshot: T) => Promise<void>
  readonly onUnsaved: () => void
  readonly onSaved: () => void
  /** Вызывается при неудачной попытке сохранения (например, backend недоступен). */
  readonly onError?: (() => void) | undefined
  readonly shouldSkipPersist?: (() => boolean) | undefined
  readonly serialize?: ((snapshot: T) => string) | undefined
}

export function bindAnnotationAutosave<T>(options: BindAnnotationAutosaveOptions<T>): () => void {
  const serialize = options.serialize ?? serializeSnapshot
  let previousSerialized = serialize(options.getSnapshot())
  let isPersisting = false
  let latestRevision = 0
  let queuedPersist: {
    readonly fileName: string
    readonly snapshot: T
    readonly revision: number
  } | null = null

  const flushPersistQueue = (): void => {
    if (isPersisting || queuedPersist === null) {
      return
    }

    const nextPersist = queuedPersist
    queuedPersist = null
    isPersisting = true

    void options
      .persistAnnotations(nextPersist.fileName, nextPersist.snapshot)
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

  return options.subscribeSnapshot(() => {
    const fileName = options.getFileName()
    const snapshot = options.getSnapshot()
    const nextSerialized = serialize(snapshot)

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
      snapshot,
      revision: latestRevision,
    }
    flushPersistQueue()
  })
}

function serializeSnapshot(snapshot: unknown): string {
  return JSON.stringify(snapshot)
}
