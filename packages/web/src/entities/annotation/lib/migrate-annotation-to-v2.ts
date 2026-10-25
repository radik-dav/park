import type { AnnotationDocument, AnnotationV2Document } from '../model/types'

/**
 * Приводит загруженный документ к v2 без изменения исходного объекта.
 * Ветки sourcePointCloud и cuboid совместимы структурно, поэтому миграция v1
 * заключается только в смене версии корня; хранимый документ не переписывается.
 */
export function migrateAnnotationToV2(document: AnnotationDocument): AnnotationV2Document {
  if (document.formatVersion === '2.0.0') {
    return document
  }

  return {
    ...document,
    formatVersion: '2.0.0',
  }
}
