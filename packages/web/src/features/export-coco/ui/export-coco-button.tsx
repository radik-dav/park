import { FileDown } from 'lucide-react'
import type { ReactElement } from 'react'

import type { ClassDefinition } from '@/entities/annotation-class'
import type { ImageAnnotationSnapshot } from '@/entities/annotation/model/image-annotation'
import { Button } from '@/shared/ui/button'
import { useToastStore } from '@/shared/ui/toast'

import { mapImageToCoco, type CocoDocument } from '../lib/map-to-coco'
import { buildCocoExportFileName } from '../model/build-coco-export-file-name'
import { downloadCocoFile } from '../model/download-coco-file'

export interface ExportCocoButtonProps {
  readonly fileName: string
  readonly width: number
  readonly height: number
  readonly classes: readonly ClassDefinition[]
  readonly snapshot: ImageAnnotationSnapshot
}

export function ExportCocoButton({
  fileName,
  width,
  height,
  classes,
  snapshot,
}: ExportCocoButtonProps): ReactElement {
  const handleExport = (): void => {
    let document: CocoDocument
    try {
      document = mapImageToCoco({
        fileName,
        width,
        height,
        classes,
        objects: snapshot.objects,
      })
    } catch (error) {
      useToastStore
        .getState()
        .showToast(
          'error',
          error instanceof Error ? error.message : 'Не удалось выполнить экспорт COCO.'
        )
      return
    }
    downloadCocoFile(document, buildCocoExportFileName(fileName))
    if (
      snapshot.tags.length > 0 ||
      snapshot.objects.some(
        (object) => object.shape.type === 'polyline' || object.shape.type === 'point'
      )
    ) {
      useToastStore
        .getState()
        .showToast('info', 'COCO: ломаные, точки и теги сцены не включены в экспорт.')
    }
  }

  return (
    <Button variant="ghost" size="sm" onClick={handleExport}>
      <FileDown size={14} aria-hidden="true" />
      Экспорт COCO
    </Button>
  )
}
