import { Download } from 'lucide-react'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer/model/use-point-cloud-viewer-store'
import { useCallback, type ReactElement } from 'react'

import { Button } from '@/shared/ui/button'

import { buildSceneExportFileName } from '../model/build-scene-export-file-name'
import { downloadJsonFile } from '../model/download-json-file'
import { mapCuboidsToSceneExportArray } from '../model/map-cuboids-to-scene-export'

export function ExportAnnotationButton(): ReactElement {
  const scene = usePointCloudViewerStore((s) => s.scene)
  const fileName = usePointCloudViewerStore((s) => s.fileName)
  const cuboids = useCuboidAnnotationStore((s) => s.cuboids)

  const handleExport = useCallback(() => {
    if (scene === null || fileName === null) {
      return
    }

    const payload = mapCuboidsToSceneExportArray(cuboids)
    downloadJsonFile(payload, buildSceneExportFileName(fileName))
  }, [scene, fileName, cuboids])

  const disabled = scene === null

  return (
    <Button variant="ghost" size="sm" onClick={handleExport} disabled={disabled}>
      <Download size={14} aria-hidden="true" />
      Экспорт JSON
    </Button>
  )
}
