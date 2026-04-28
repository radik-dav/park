import { StrictMode, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'

import type { PointCloudScene } from '@/entities/point-cloud'
import { ImportPointCloudPanel } from '@/features/import-point-cloud'
import { PointCloudViewer, usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

function App(): ReactElement {
  const setScene = usePointCloudViewerStore((state) => state.setScene)
  const clearScene = usePointCloudViewerStore((state) => state.clearScene)

  function handleSceneParsed(scene: PointCloudScene): void {
    setScene(scene)
  }

  return (
    <main className="mx-auto max-w-5xl space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Приложение разметки облаков точек</h1>
      <ImportPointCloudPanel onSceneParsed={handleSceneParsed} onImportError={clearScene} />
      <PointCloudViewer />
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
