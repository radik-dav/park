import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'

import { setAnnotationRestoreInProgress } from './annotation-autosave-guard'
import { loadAnnotationsFromStorage } from './annotation-storage'
import { useAnnotationSaveStatusStore } from './use-annotation-save-status-store'

export function restoreSceneAnnotationsFromStorage(
  sceneFileName: string,
  storage?: Storage
): boolean {
  const cuboids = loadAnnotationsFromStorage(sceneFileName, storage)
  if (cuboids === null) {
    useAnnotationSaveStatusStore.getState().markSaved()
    return false
  }

  setAnnotationRestoreInProgress(true)
  try {
    useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
    useAnnotationSaveStatusStore.getState().markSaved()
    return true
  } finally {
    setAnnotationRestoreInProgress(false)
  }
}
