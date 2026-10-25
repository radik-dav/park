import { FileDown } from 'lucide-react'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer/model/use-point-cloud-viewer-store'
import { useCallback, type ReactElement } from 'react'

import { Button } from '@/shared/ui/button'

import { useAnnotationClassesStore } from '@/features/annotation-classes'

import { mapCuboidsToKitti } from '../lib/map-to-kitti'
import { buildKittiExportFileName } from '../model/build-kitti-export-file-name'
import { downloadKittiFile } from '../model/download-kitti-file'

/**
 * Экспорт KITTI label file (issue #54): одна строка на cuboid,
 * velodyne-конвенция координат (ADR-016).
 */
export function ExportKittiButton(): ReactElement {
  const scene = usePointCloudViewerStore((s) => s.scene)
  const fileName = usePointCloudViewerStore((s) => s.fileName)
  const cuboids = useCuboidAnnotationStore((s) => s.cuboids)

  const handleExport = useCallback(() => {
    if (scene === null || fileName === null) {
      return
    }

    const content = mapCuboidsToKitti(cuboids, useAnnotationClassesStore.getState().classes)
    downloadKittiFile(content, buildKittiExportFileName(fileName))
  }, [scene, fileName, cuboids])

  const disabled = scene?.kind !== 'point_cloud'

  return (
    <Button variant="ghost" size="sm" onClick={handleExport} disabled={disabled}>
      <FileDown size={14} aria-hidden="true" />
      Экспорт KITTI
    </Button>
  )
}
