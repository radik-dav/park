import { useEffect } from 'react'

import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

import { isAnnotationAutosaveSuppressed } from './annotation-autosave-guard'
import { bindAnnotationAutosave } from './bind-annotation-autosave'
import { useAnnotationSaveStatusStore } from './use-annotation-save-status-store'

export { runWithAnnotationAutosaveSuppressed } from './annotation-autosave-guard'

export function useAnnotationAutosave(): void {
  const markUnsaved = useAnnotationSaveStatusStore((state) => state.markUnsaved)
  const markSaved = useAnnotationSaveStatusStore((state) => state.markSaved)

  useEffect(() => {
    const unbind = bindAnnotationAutosave({
      getFileName: () => usePointCloudViewerStore.getState().fileName,
      getCuboids: () => useCuboidAnnotationStore.getState().cuboids,
      subscribeCuboids: (listener) =>
        useCuboidAnnotationStore.subscribe((state, previousState) => {
          if (state.cuboids !== previousState.cuboids) {
            listener()
          }
        }),
      onUnsaved: markUnsaved,
      onSaved: markSaved,
      shouldSkipPersist: () => isAnnotationAutosaveSuppressed(),
    })

    return unbind
  }, [markUnsaved, markSaved])
}
