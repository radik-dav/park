import { FileArchive } from 'lucide-react'
import type { ReactElement } from 'react'

import type { ClassDefinition } from '@/entities/annotation-class'
import type { ImageAnnotationSnapshot } from '@/entities/annotation/model/image-annotation'
import { Button } from '@/shared/ui/button'
import { useToastStore } from '@/shared/ui/toast'

import { mapImageToYolo, type YoloMapping } from '../lib/map-to-yolo'
import { buildYoloExportFileName, buildYoloZip } from '../model/build-yolo-zip'
import { downloadYoloZip } from '../model/download-yolo-zip'

export interface ExportYoloButtonProps {
  readonly fileName: string
  readonly width: number
  readonly height: number
  readonly classes: readonly ClassDefinition[]
  readonly snapshot: ImageAnnotationSnapshot
}

export function ExportYoloButton({
  fileName,
  width,
  height,
  classes,
  snapshot,
}: ExportYoloButtonProps): ReactElement {
  const handleExport = (): void => {
    let mapping: YoloMapping
    try {
      mapping = mapImageToYolo({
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
          error instanceof Error ? error.message : 'Не удалось выполнить экспорт YOLO.'
        )
      return
    }
    downloadYoloZip(
      buildYoloZip({
        sceneFileName: fileName,
        labels: mapping.labels,
        classesText: mapping.classesText,
      }),
      buildYoloExportFileName(fileName)
    )
    if (
      snapshot.tags.length > 0 ||
      snapshot.objects.some((object) => object.shape.type !== 'rect')
    ) {
      useToastStore
        .getState()
        .showToast('info', 'YOLO: полигоны, ломаные, точки и теги сцены не включены в экспорт.')
    }
  }

  return (
    <Button variant="ghost" size="sm" onClick={handleExport}>
      <FileArchive size={14} aria-hidden="true" />
      Экспорт YOLO
    </Button>
  )
}
