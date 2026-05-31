import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer/model/use-point-cloud-viewer-store'
import { useCallback, type ReactElement } from 'react'

import { downloadAnnotationJson } from '../model/download-annotation-json'
import { mapToAnnotationV1 } from '../model/map-to-annotation-v1'

export function ExportAnnotationButton(): ReactElement {
  const scene = usePointCloudViewerStore((s) => s.scene)
  const sceneId = usePointCloudViewerStore((s) => s.sceneId)
  const fileName = usePointCloudViewerStore((s) => s.fileName)
  const cuboids = useCuboidAnnotationStore((s) => s.cuboids)

  const handleExport = useCallback(() => {
    if (scene === null || sceneId === null || fileName === null) {
      return
    }

    const annotation = mapToAnnotationV1({ cuboids, sceneId, fileName, format: scene.format })
    const exportFileName = fileName.replace(/\.(pcd|ply)$/i, '') + '-annotation.json'
    downloadAnnotationJson(annotation, exportFileName)
  }, [scene, sceneId, fileName, cuboids])

  const disabled = scene === null

  return (
    <button
      type="button"
      onClick={handleExport}
      disabled={disabled}
      className="rounded border px-4 py-2 disabled:opacity-40 disabled:cursor-not-allowed"
    >
      Экспортировать аннотации
    </button>
  )
}
