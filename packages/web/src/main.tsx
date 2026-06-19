import { StrictMode, useMemo, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'

import {
  restoreSceneAnnotations,
  runWithAnnotationAutosaveSuppressed,
  saveAnnotations,
  useAnnotationAutosave,
  useAnnotationSaveStatusStore,
} from '@/features/autosave-annotations'
import { mapToAnnotationV1 } from '@/features/export-annotation'
import {
  applyFailedSceneImport,
  applySuccessfulSceneImport,
} from '@/features/import-point-cloud/lib/apply-scene-import'
import { ImportPointCloudPanel } from '@/features/import-point-cloud'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import type { PointCloudScene } from '@/entities/point-cloud'
import { CuboidAnnotationSidebar, useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { PointCloudViewer, usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

function App(): ReactElement {
  const pointCloudSceneData = usePointCloudViewerStore((state) => state.scene)
  const setScene = usePointCloudViewerStore((state) => state.setScene)
  const clearScene = usePointCloudViewerStore((state) => state.clearScene)
  const resetCuboidMarkup = useCuboidAnnotationStore((state) => state.clearAll)

  const autosaveOptions = useMemo(
    () => ({
      getFileName: () => usePointCloudViewerStore.getState().fileName,
      getCuboids: () => useCuboidAnnotationStore.getState().cuboids,
      subscribeCuboids: (listener: () => void) =>
        useCuboidAnnotationStore.subscribe((state, previousState) => {
          if (state.cuboids !== previousState.cuboids) {
            listener()
          }
        }),
      persistAnnotations: async (fileName: string, cuboids: readonly CuboidAnnotation[]) => {
        const scene = usePointCloudViewerStore.getState().scene
        if (scene === null) {
          return
        }

        const document = mapToAnnotationV1({
          cuboids,
          sceneId: fileName,
          fileName,
          format: scene.format,
        })

        await saveAnnotations(document)
      },
    }),
    []
  )

  useAnnotationAutosave(autosaveOptions)

  const sessionActions = {
    resetCuboidMarkup,
    setScene,
    clearScene,
    restoreAnnotationsForScene: (fileName: string) => {
      void restoreSceneAnnotations(fileName, {
        replaceCuboids: (cuboids) => {
          useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
        },
      })
    },
  }

  function handleSceneParsed(scene: PointCloudScene, fileName: string): void {
    runWithAnnotationAutosaveSuppressed(() => {
      useAnnotationSaveStatusStore.getState().reset()
      applySuccessfulSceneImport(scene, fileName, sessionActions)
    })
  }

  function handleCloudImportFailed(): void {
    runWithAnnotationAutosaveSuppressed(() => {
      useAnnotationSaveStatusStore.getState().reset()
      applyFailedSceneImport(sessionActions)
    })
  }

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Приложение разметки облаков точек</h1>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
        <div className="min-w-0 flex-1 space-y-4">
          <ImportPointCloudPanel
            onSceneParsed={handleSceneParsed}
            onImportError={handleCloudImportFailed}
          />
          <PointCloudViewer />
        </div>
        <CuboidAnnotationSidebar pointCloudScene={pointCloudSceneData} />
      </div>
    </main>
  )
}

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Не найден корневой элемент #root')
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>
)
