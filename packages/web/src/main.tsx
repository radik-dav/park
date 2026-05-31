import { StrictMode, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'

import type { PointCloudScene } from '@/entities/point-cloud'
import { ImportPointCloudPanel } from '@/features/import-point-cloud'
import { CuboidAnnotationSidebar, useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { PointCloudViewer, usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

function App(): ReactElement {
  const pointCloudSceneData = usePointCloudViewerStore((state) => state.scene)
  const setScene = usePointCloudViewerStore((state) => state.setScene)
  const clearScene = usePointCloudViewerStore((state) => state.clearScene)
  const resetCuboidMarkup = useCuboidAnnotationStore((state) => state.clearAll)

  function handleSceneParsed(scene: PointCloudScene, fileName: string): void {
    resetCuboidMarkup()
    setScene(scene, fileName)
  }

  function handleCloudImportFailed(): void {
    resetCuboidMarkup()
    clearScene()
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
