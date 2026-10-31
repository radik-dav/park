import { useEffect } from 'react'

import { isAnnotationAutosaveSuppressed } from './annotation-autosave-guard'
import { bindAnnotationAutosave } from './bind-annotation-autosave'
import { useAnnotationSaveStatusStore } from './use-annotation-save-status-store'

export { runWithAnnotationAutosaveSuppressed } from './annotation-autosave-guard'

export interface UseAnnotationAutosaveOptions<T> {
  readonly getFileName: () => string | null
  readonly getSnapshot: () => T
  readonly subscribeSnapshot: (listener: () => void) => () => void
  readonly persistAnnotations: (fileName: string, snapshot: T) => Promise<void>
  /** Вызывается при неудачной попытке сохранения (например, backend недоступен). */
  readonly onPersistError?: (() => void) | undefined
  readonly shouldSkipPersist?: (() => boolean) | undefined
}

export function useAnnotationAutosave<T>(options: UseAnnotationAutosaveOptions<T>): void {
  const markUnsaved = useAnnotationSaveStatusStore((state) => state.markUnsaved)
  const markSaved = useAnnotationSaveStatusStore((state) => state.markSaved)
  const {
    getSnapshot,
    getFileName,
    onPersistError,
    persistAnnotations,
    shouldSkipPersist,
    subscribeSnapshot,
  } = options

  useEffect(() => {
    const unbind = bindAnnotationAutosave({
      getFileName,
      getSnapshot,
      subscribeSnapshot,
      persistAnnotations,
      onUnsaved: markUnsaved,
      onSaved: markSaved,
      onError: onPersistError,
      shouldSkipPersist: () => isAnnotationAutosaveSuppressed() || shouldSkipPersist?.() === true,
    })

    return unbind
  }, [
    getSnapshot,
    getFileName,
    markSaved,
    markUnsaved,
    onPersistError,
    persistAnnotations,
    shouldSkipPersist,
    subscribeSnapshot,
  ])
}
