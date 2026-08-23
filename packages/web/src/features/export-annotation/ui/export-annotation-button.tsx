import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer/model/use-point-cloud-viewer-store'
import { useCallback, type ReactElement } from 'react'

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
    <button
      type="button"
      onClick={handleExport}
      disabled={disabled}
      className="rounded border border-slate-300 bg-white px-4 py-2 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
    >
      Экспорт JSON
    </button>
  )
}
