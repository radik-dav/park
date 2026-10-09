import { StrictMode, useMemo, useState, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'

import './index.css'

import {
  restoreSceneAnnotations,
  runWithAnnotationAutosaveSuppressed,
  saveAnnotations,
  useAnnotationAutosave,
  useAnnotationSaveStatusStore,
} from '@/features/autosave-annotations'
import { mapToAnnotationV1 } from '@/features/export-annotation'
import {
  useAnnotationKeyboardShortcuts,
  type ShortcutTransformMode,
} from '@/features/keyboard-shortcuts'
import { ThemeToggleButton } from '@/features/theme'
import {
  applyFailedSceneImport,
  applySuccessfulSceneImport,
} from '@/features/import-point-cloud/lib/apply-scene-import'
import { ImportPointCloudOverlay, usePointCloudFileImport } from '@/features/import-point-cloud'
import { createDefaultCuboid } from '@/entities/cuboid-annotation'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import type { PointCloudScene } from '@/entities/point-cloud'
import { ErrorBoundary } from '@/shared/ui/error-boundary'
import { ToastViewport, useToastStore } from '@/shared/ui/toast'
import { CuboidAnnotationSidebar, useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { PointCloudViewer, usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

function showErrorMessage(message: string): void {
  useToastStore.getState().showToast('error', message)
}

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
      onPersistError: () => {
        showErrorMessage('Не удалось сохранить аннотации: проверьте доступность backend')
      },
    }),
    []
  )

  useAnnotationAutosave(autosaveOptions)

  const shortcutHandlers = useMemo(
    () => ({
      isSceneLoaded: () => usePointCloudViewerStore.getState().scene !== null,
      addCuboid: () => {
        const scene = usePointCloudViewerStore.getState().scene
        useCuboidAnnotationStore.getState().addCuboid(createDefaultCuboid(scene))
      },
      removeSelectedCuboid: () => {
        const { selectedId, removeCuboid } = useCuboidAnnotationStore.getState()
        if (selectedId !== null) {
          removeCuboid(selectedId)
        }
      },
      setTransformMode: (mode: ShortcutTransformMode) => {
        useCuboidAnnotationStore.getState().setTransformMode(mode)
      },
      clearSelection: () => {
        useCuboidAnnotationStore.getState().selectCuboid(null)
      },
      undo: () => {
        useCuboidAnnotationStore.getState().undo()
      },
      redo: () => {
        useCuboidAnnotationStore.getState().redo()
      },
    }),
    []
  )

  useAnnotationKeyboardShortcuts(shortcutHandlers)

  const sessionActions = {
    resetCuboidMarkup,
    setScene,
    clearScene,
    restoreAnnotationsForScene: (fileName: string) => {
      restoreSceneAnnotations(fileName, {
        replaceCuboids: (cuboids) => {
          useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
        },
      }).catch(() => {
        showErrorMessage('Не удалось загрузить сохранённые аннотации сцены')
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

  const [isSidebarVisible, setIsSidebarVisible] = useState(true)

  const {
    status: importStatus,
    message: importMessage,
    isDragOver: isImportDragOver,
    setFileInputNode,
    openFilePicker,
    handleInputChange: handleImportInputChange,
    handleDrop: handleImportDrop,
    handleDragOver: handleImportDragOver,
    handleDragLeave: handleImportDragLeave,
  } = usePointCloudFileImport({
    onSceneParsed: handleSceneParsed,
    onImportError: handleCloudImportFailed,
  })

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto flex w-full max-w-[1920px] flex-col gap-4 p-4 lg:p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold lg:text-2xl">Приложение разметки облаков точек</h1>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setIsSidebarVisible((visible) => !visible)
              }}
              aria-pressed={isSidebarVisible}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {isSidebarVisible ? 'Скрыть панель' : 'Показать панель'}
            </button>
            <ThemeToggleButton />
          </div>
        </header>
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-6">
          <div
            className={`relative min-h-[320px] min-w-0 flex-1 ${
              isImportDragOver ? 'ring-2 ring-inset ring-emerald-500' : ''
            }`}
            onDrop={(event) => void handleImportDrop(event)}
            onDragOver={handleImportDragOver}
            onDragLeave={handleImportDragLeave}
          >
            <PointCloudViewer />
            {pointCloudSceneData === null ? (
              <ImportPointCloudOverlay
                status={importStatus}
                message={importMessage}
                onPickFile={openFilePicker}
              />
            ) : null}
            <input
              id="point-cloud-file-input"
              ref={setFileInputNode}
              type="file"
              accept=".pcd,.ply,.las,.laz"
              className="hidden"
              aria-label="Выбрать файл облака точек"
              onChange={(event) => void handleImportInputChange(event)}
            />
          </div>
          {isSidebarVisible ? (
            <CuboidAnnotationSidebar pointCloudScene={pointCloudSceneData} />
          ) : null}
        </div>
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
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
    <ToastViewport />
  </StrictMode>
)
