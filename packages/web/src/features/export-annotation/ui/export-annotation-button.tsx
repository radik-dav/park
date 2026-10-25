import { Download } from 'lucide-react'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer/model/use-point-cloud-viewer-store'
import { useCallback, type ReactElement } from 'react'

import { getRestoredAnnotationDocument } from '@/entities/annotation'
import { useAnnotationClassesStore } from '@/features/annotation-classes'
import { useAuthStore } from '@/features/auth'
import { Button } from '@/shared/ui/button'

import { buildSceneExportFileName } from '../model/build-scene-export-file-name'
import { downloadJsonFile } from '../model/download-json-file'
import { mapToAnnotationV2 } from '../model/map-to-annotation-v2'

export function ExportAnnotationButton(): ReactElement {
  const scene = usePointCloudViewerStore((s) => s.scene)
  const fileName = usePointCloudViewerStore((s) => s.fileName)
  const cuboids = useCuboidAnnotationStore((s) => s.cuboids)

  const handleExport = useCallback(() => {
    if (scene?.kind !== 'point_cloud' || fileName === null) {
      return
    }

    const payload = mapToAnnotationV2({
      cuboids,
      classes: useAnnotationClassesStore.getState().classes,
      sceneId: fileName,
      fileName,
      format: scene.format,
      sourceDocument: getRestoredAnnotationDocument(fileName),
      annotator: useAuthStore.getState().user?.username,
    })
    downloadJsonFile(payload, buildSceneExportFileName(fileName))
  }, [scene, fileName, cuboids])

  const disabled = scene?.kind !== 'point_cloud'

  return (
    <Button variant="ghost" size="sm" onClick={handleExport} disabled={disabled}>
      <Download size={14} aria-hidden="true" />
      Экспорт JSON
    </Button>
  )
}
