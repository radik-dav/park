import { Download } from 'lucide-react'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer/model/use-point-cloud-viewer-store'
import { useCallback, type ReactElement } from 'react'

import { getRestoredAnnotationDocument } from '@/entities/annotation'
import type { ImageAnnotationSnapshot } from '@/entities/annotation/model/image-annotation'
import { useAnnotationClassesStore } from '@/features/annotation-classes'
import { useAuthStore } from '@/features/auth'
import { Button } from '@/shared/ui/button'

import { buildSceneExportFileName } from '../model/build-scene-export-file-name'
import { downloadJsonFile } from '../model/download-json-file'
import { mapImageToAnnotationV2 } from '../model/map-image-to-annotation-v2'
import { mapToAnnotationV2 } from '../model/map-to-annotation-v2'

export interface ExportAnnotationButtonProps {
  readonly imageSnapshot?: ImageAnnotationSnapshot | undefined
}

export function ExportAnnotationButton({
  imageSnapshot,
}: ExportAnnotationButtonProps): ReactElement {
  const scene = usePointCloudViewerStore((s) => s.scene)
  const fileName = usePointCloudViewerStore((s) => s.fileName)
  const cuboids = useCuboidAnnotationStore((s) => s.cuboids)

  const handleExport = useCallback(() => {
    if (scene === null || fileName === null) {
      return
    }

    const classes = useAnnotationClassesStore.getState().classes
    const sourceDocument = getRestoredAnnotationDocument(fileName)
    const annotator = useAuthStore.getState().user?.username
    const payload =
      scene.kind === 'image'
        ? mapImageToAnnotationV2({
            objects: imageSnapshot?.objects ?? [],
            tags: imageSnapshot?.tags ?? [],
            classes,
            sceneId: fileName,
            fileName,
            width: scene.width,
            height: scene.height,
            sourceDocument,
            annotator,
          })
        : mapToAnnotationV2({
            cuboids,
            classes,
            sceneId: fileName,
            fileName,
            format: scene.format,
            sourceDocument,
            annotator,
          })
    downloadJsonFile(payload, buildSceneExportFileName(fileName))
  }, [scene, fileName, cuboids, imageSnapshot])

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={handleExport}
      disabled={scene === null || fileName === null}
    >
      <Download size={14} aria-hidden="true" />
      Экспорт JSON
    </Button>
  )
}
