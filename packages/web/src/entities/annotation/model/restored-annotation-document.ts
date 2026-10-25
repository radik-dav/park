import type { AnnotationV2Document } from './types'

interface RestoredAnnotationDocument {
  readonly sceneFileName: string
  readonly document: AnnotationV2Document
}

let restored: RestoredAnnotationDocument | null = null

export function setRestoredAnnotationDocument(
  sceneFileName: string,
  document: AnnotationV2Document | null
): void {
  restored = document === null ? null : { sceneFileName, document }
}

export function getRestoredAnnotationDocument(
  sceneFileName: string
): AnnotationV2Document | undefined {
  return restored?.sceneFileName === sceneFileName ? restored.document : undefined
}
