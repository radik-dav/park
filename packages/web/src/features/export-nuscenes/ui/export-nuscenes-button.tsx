import { FileArchive } from 'lucide-react'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer/model/use-point-cloud-viewer-store'
import { useCallback, type ReactElement } from 'react'

import { Button } from '@/shared/ui/button'

import { useAnnotationClassesStore } from '@/features/annotation-classes'

import { mapCuboidsToNuscenesTables } from '../lib/map-to-nuscenes'
import { buildNuscenesExportFileName, buildNuscenesZip } from '../model/build-nuscenes-zip'
import { downloadNuscenesZip } from '../model/download-nuscenes-zip'

/**
 * Экспорт nuScenes (issue #55): zip с devkit-таблицами (`v1.0-pca/*.json`),
 * кватернионы из yaw, детерминированные токены (ADR-017).
 */
export function ExportNuscenesButton(): ReactElement {
  const scene = usePointCloudViewerStore((s) => s.scene)
  const fileName = usePointCloudViewerStore((s) => s.fileName)
  const cuboids = useCuboidAnnotationStore((s) => s.cuboids)

  const handleExport = useCallback(() => {
    if (scene?.kind !== 'point_cloud' || fileName === null) {
      return
    }

    const tables = mapCuboidsToNuscenesTables({
      cuboids,
      classes: useAnnotationClassesStore.getState().classes,
      sceneKey: fileName,
      fileName,
      format: scene.format,
    })
    downloadNuscenesZip(buildNuscenesZip(tables), buildNuscenesExportFileName(fileName))
  }, [scene, fileName, cuboids])

  const disabled = scene?.kind !== 'point_cloud'

  return (
    <Button variant="ghost" size="sm" onClick={handleExport} disabled={disabled}>
      <FileArchive size={14} aria-hidden="true" />
      Экспорт nuScenes
    </Button>
  )
}
