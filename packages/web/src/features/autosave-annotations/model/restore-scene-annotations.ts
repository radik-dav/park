import type { CuboidAnnotation } from '@/entities/cuboid-annotation'

import { loadAnnotations } from '../api/annotation-api'
import { setAnnotationRestoreInProgress } from './annotation-autosave-guard'
import {
  mapAnnotationV1ToCuboids,
  type AnnotationDocumentForCuboids,
} from './map-annotation-v1-to-cuboids'
import { useAnnotationSaveStatusStore } from './use-annotation-save-status-store'

export interface RestoreSceneAnnotationsOptions {
  replaceCuboids: (cuboids: readonly CuboidAnnotation[]) => void
}

let latestRestoreRequestId = 0

export async function restoreSceneAnnotations(
  sceneFileName: string,
  options: RestoreSceneAnnotationsOptions
): Promise<boolean> {
  latestRestoreRequestId += 1
  const requestId = latestRestoreRequestId
  const document = await loadAnnotations<AnnotationDocumentForCuboids>(sceneFileName)
  if (requestId !== latestRestoreRequestId) {
    return false
  }

  if (document === null) {
    useAnnotationSaveStatusStore.getState().markSaved()
    return false
  }

  setAnnotationRestoreInProgress(true)
  try {
    options.replaceCuboids(mapAnnotationV1ToCuboids(document))
    useAnnotationSaveStatusStore.getState().markSaved()
    return true
  } finally {
    setAnnotationRestoreInProgress(false)
  }
}
