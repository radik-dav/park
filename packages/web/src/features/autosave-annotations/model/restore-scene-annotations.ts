import { migrateAnnotationToV2, setRestoredAnnotationDocument } from '@/entities/annotation'
import type { AnnotationDocument, AnnotationV2Document } from '@/entities/annotation'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import { useAnnotationClassesStore } from '@/features/annotation-classes'

import { loadAnnotations } from '../api/annotation-api'
import { setAnnotationRestoreInProgress } from './annotation-autosave-guard'
import { mapAnnotationV2ToCuboids } from './map-annotation-v2-to-cuboids'
import { useAnnotationSaveStatusStore } from './use-annotation-save-status-store'

export interface RestoreSceneAnnotationsOptions {
  replaceCuboids: (cuboids: readonly CuboidAnnotation[]) => void
}

let latestRestoreRequestId = 0

export async function restoreSceneAnnotations(
  sceneFileName: string,
  options: RestoreSceneAnnotationsOptions
): Promise<boolean | null> {
  latestRestoreRequestId += 1
  const requestId = latestRestoreRequestId
  const document = await loadAnnotations<AnnotationDocument>(sceneFileName)
  if (requestId !== latestRestoreRequestId) {
    return null
  }

  if (document === null) {
    setRestoredAnnotationDocument(sceneFileName, null)
    useAnnotationSaveStatusStore.getState().markSaved()
    return false
  }

  setAnnotationRestoreInProgress(true)
  try {
    const migratedDocument = migrateAnnotationToV2(document)
    const cuboids = await resolveClassRefs(migratedDocument)
    if (requestId !== latestRestoreRequestId) {
      return null
    }
    setRestoredAnnotationDocument(sceneFileName, migratedDocument)
    options.replaceCuboids(cuboids)
    useAnnotationSaveStatusStore.getState().markSaved()
    return true
  } finally {
    setAnnotationRestoreInProgress(false)
  }
}

/**
 * Маппит v2-документ в cuboids, регистрируя классы в справочнике:
 * документные classDefinitions (отсутствующие глобально) — с их цветом,
 * свободные label — авто-регистрация (slug + цвет из палитры).
 * При недоступном backend cuboids сохраняют сырые ссылки — документ не теряется.
 */
async function resolveClassRefs(
  document: AnnotationV2Document
): Promise<readonly CuboidAnnotation[]> {
  const { cuboids, labelRefs, definitions } = mapAnnotationV2ToCuboids(document)
  const classesStore = useAnnotationClassesStore.getState()

  for (const definition of definitions) {
    await classesStore.ensureClassFromDefinition(definition)
  }

  if (labelRefs.length === 0) {
    return cuboids
  }

  const resolvedByLabel = new Map<string, string>()
  for (const ref of labelRefs) {
    if (!resolvedByLabel.has(ref.label)) {
      const id = await classesStore.ensureClassForLabel(ref.label)
      if (id !== null) {
        resolvedByLabel.set(ref.label, id)
      }
    }
  }

  const refByCuboidId = new Map(labelRefs.map((ref) => [ref.cuboidId, ref.label]))
  return cuboids.map((cuboid) => {
    const label = refByCuboidId.get(cuboid.id)
    const resolvedId = label === undefined ? undefined : resolvedByLabel.get(label)
    if (resolvedId === undefined) {
      return cuboid
    }
    return { ...cuboid, classId: resolvedId }
  })
}
