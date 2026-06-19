import { useEffect } from 'react'

import type { CuboidAnnotation } from '@/entities/cuboid-annotation'

import { isAnnotationAutosaveSuppressed } from './annotation-autosave-guard'
import { bindAnnotationAutosave } from './bind-annotation-autosave'
import { useAnnotationSaveStatusStore } from './use-annotation-save-status-store'

export { runWithAnnotationAutosaveSuppressed } from './annotation-autosave-guard'

export interface UseAnnotationAutosaveOptions {
  getFileName: () => string | null
  getCuboids: () => readonly CuboidAnnotation[]
  subscribeCuboids: (listener: () => void) => () => void
  persistAnnotations: (fileName: string, cuboids: readonly CuboidAnnotation[]) => Promise<void>
  shouldSkipPersist?: () => boolean
}

export function useAnnotationAutosave(options: UseAnnotationAutosaveOptions): void {
  const markUnsaved = useAnnotationSaveStatusStore((state) => state.markUnsaved)
  const markSaved = useAnnotationSaveStatusStore((state) => state.markSaved)
  const { getCuboids, getFileName, persistAnnotations, shouldSkipPersist, subscribeCuboids } =
    options

  useEffect(() => {
    const unbind = bindAnnotationAutosave({
      getFileName,
      getCuboids,
      subscribeCuboids,
      persistAnnotations,
      onUnsaved: markUnsaved,
      onSaved: markSaved,
      shouldSkipPersist: () => isAnnotationAutosaveSuppressed() || shouldSkipPersist?.() === true,
    })

    return unbind
  }, [
    getCuboids,
    getFileName,
    markSaved,
    markUnsaved,
    persistAnnotations,
    shouldSkipPersist,
    subscribeCuboids,
  ])
}
