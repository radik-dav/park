import { StrictMode, useEffect, useMemo, useState, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'

import './index.css'

import {
  restoreSceneAnnotations,
  runWithAnnotationAutosaveSuppressed,
  saveAnnotations,
  useAnnotationAutosave,
  useAnnotationSaveStatusStore,
} from '@/features/autosave-annotations'
import { useAnnotationClassesStore } from '@/features/annotation-classes'
import { LoginView, useAuthStore } from '@/features/auth'
import { useCameraPresetsStore } from '@/features/camera-presets'
import { mapImageToAnnotationV2, mapToAnnotationV2 } from '@/features/export-annotation'
import { useMeasureDistanceStore } from '@/features/measure-distance'
import {
  useAnnotationKeyboardShortcuts,
  type ShortcutCameraPreset,
  type ShortcutImageTool,
  type ShortcutTransformMode,
} from '@/features/keyboard-shortcuts'
import {
  applyFailedSceneImport,
  applySuccessfulSceneImport,
} from '@/features/import-point-cloud/lib/apply-scene-import'
import {
  formatImportProgressMessage,
  ImportPointCloudOverlay,
  useSceneFileImport,
} from '@/features/import-point-cloud'
import {
  fetchSceneCloudFile,
  useExpectedSceneFileStore,
  type OpenHfSceneTarget,
} from '@/features/open-scene'
import { useReviewStore } from '@/features/review-workflow'
import { useSceneLibraryStore } from '@/features/scene-library'
import { getRestoredAnnotationDocument } from '@/entities/annotation'
import type { ImageAnnotationSnapshot } from '@/entities/annotation/model/image-annotation'
import { createDefaultCuboid } from '@/entities/cuboid-annotation'
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import { decodeImageFile, getImagePixelWarning, type SceneData } from '@/entities/scene'
import { useAppViewStore } from '@/shared/model/app-view-store'
import { ErrorBoundary } from '@/shared/ui/error-boundary'
import { ToastViewport, useToastStore } from '@/shared/ui/toast'
import {
  isPointCloudImportCancelledError,
  parsePointCloudFile,
} from '@/shared/wasm/point-cloud-parser'
import { AppHeader, AppStatusBar } from '@/widgets/app-shell'
import { CuboidAnnotationSidebar, useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import {
  ImageAnnotationSidebar,
  ImageEditor,
  useImageAnnotationStore,
} from '@/widgets/image-viewer'
import {
  PointCloudViewer,
  ViewerToolbar,
  usePointCloudViewerStore,
} from '@/widgets/point-cloud-viewer'
import { SceneLibraryPage } from '@/widgets/scene-library'

type AnnotationEditorSnapshot =
  | { readonly kind: 'point_cloud'; readonly cuboids: readonly CuboidAnnotation[] }
  | ({ readonly kind: 'image' } & ImageAnnotationSnapshot)

function getAnnotationEditorSnapshot(): AnnotationEditorSnapshot {
  if (usePointCloudViewerStore.getState().scene?.kind === 'image') {
    const { objects, tags } = useImageAnnotationStore.getState()
    return { kind: 'image', objects, tags }
  }
  return { kind: 'point_cloud', cuboids: useCuboidAnnotationStore.getState().cuboids }
}

function showErrorMessage(message: string): void {
  useToastStore.getState().showToast('error', message)
}

/**
 * Привязка review-состояния к открытой сцене (issue #59): ищем сцену в реестре
 * по sceneKey; для новой локальной сцены summary ещё нет — id появится после
 * первого автосохранения (см. persistAnnotations).
 */
function bindReviewScene(sceneKey: string): void {
  const summary = useSceneLibraryStore.getState().scenes.find((s) => s.sceneKey === sceneKey)
  useReviewStore.getState().bindScene(sceneKey, summary ?? null)
}

function App(): ReactElement {
  const pointCloudSceneData = usePointCloudViewerStore((state) => state.scene)
  const setScene = usePointCloudViewerStore((state) => state.setScene)
  const clearScene = usePointCloudViewerStore((state) => state.clearScene)
  const resetCuboidMarkup = useCuboidAnnotationStore((state) => state.clearAll)
  const view = useAppViewStore((state) => state.view)
  const openLibrary = useAppViewStore((state) => state.openLibrary)
  const openEditor = useAppViewStore((state) => state.openEditor)
  const authStatus = useAuthStore((state) => state.status)

  // При старте: сохранённый токен → me() (200 → authenticated, 401 → login).
  useEffect(() => {
    if (useAuthStore.getState().status === 'checking') {
      useAuthStore
        .getState()
        .checkSession()
        .catch((error: unknown) => {
          showErrorMessage(error instanceof Error ? error.message : 'Не удалось проверить сессию')
        })
    } else if (useAuthStore.getState().status === 'anonymous') {
      useAppViewStore.getState().openLogin()
    }
  }, [])

  // Стартовый экран: если реестр непуст — показываем библиотеку (один раз на вход).
  // Параллельно грузим справочник классов (для цветов сцены и автосохранения).
  // Запросы идут только после успешной аутентификации (все endpoints защищены).
  useEffect(() => {
    if (authStatus !== 'authenticated') {
      return
    }
    void useAnnotationClassesStore.getState().refresh()
    void useSceneLibraryStore
      .getState()
      .refresh()
      .then(() => {
        if (useSceneLibraryStore.getState().scenes.length > 0) {
          useAppViewStore.getState().openLibrary()
        }
      })
  }, [authStatus])

  const autosaveOptions = useMemo(
    () => ({
      getFileName: () => usePointCloudViewerStore.getState().fileName,
      getSnapshot: getAnnotationEditorSnapshot,
      subscribeSnapshot: (listener: () => void) => {
        const unsubscribeCuboids = useCuboidAnnotationStore.subscribe((state, previousState) => {
          if (state.cuboids !== previousState.cuboids) {
            listener()
          }
        })
        const unsubscribeImage = useImageAnnotationStore.subscribe((state, previousState) => {
          if (state.objects !== previousState.objects || state.tags !== previousState.tags) {
            listener()
          }
        })
        const unsubscribeScene = usePointCloudViewerStore.subscribe((state, previousState) => {
          if (
            state.scene?.kind !== previousState.scene?.kind ||
            state.fileName !== previousState.fileName
          ) {
            listener()
          }
        })
        return () => {
          unsubscribeCuboids()
          unsubscribeImage()
          unsubscribeScene()
        }
      },
      persistAnnotations: async (fileName: string, snapshot: AnnotationEditorSnapshot) => {
        const scene = usePointCloudViewerStore.getState().scene
        if (scene === null) {
          return
        }

        const annotator = useAuthStore.getState().user?.username
        const classes = useAnnotationClassesStore.getState().classes
        const sourceDocument = getRestoredAnnotationDocument(fileName)
        const document =
          snapshot.kind === 'image' && scene.kind === 'image'
            ? mapImageToAnnotationV2({
                objects: snapshot.objects,
                tags: snapshot.tags,
                classes,
                sceneId: fileName,
                fileName,
                width: scene.width,
                height: scene.height,
                sourceDocument,
                annotator,
              })
            : snapshot.kind === 'point_cloud' && scene.kind === 'point_cloud'
              ? mapToAnnotationV2({
                  cuboids: snapshot.cuboids,
                  classes,
                  sceneId: fileName,
                  fileName,
                  format: scene.format,
                  sourceDocument,
                  annotator,
                })
              : null
        if (document === null) {
          return
        }

        const saved = await saveAnnotations(document)
        // Автосброс не-draft → draft (issue #59): статус после сохранения.
        if (saved.sceneStatus !== undefined) {
          useReviewStore.getState().applySavedStatus(saved.sceneStatus)
        }
        // Новая локальная сцена: после первого сохранения появляется в реестре —
        // подтягиваем numeric id для переходов статуса.
        if (useReviewStore.getState().sceneId === null) {
          await useSceneLibraryStore.getState().refresh()
          const summary = useSceneLibraryStore
            .getState()
            .scenes.find((s) => s.sceneKey === fileName)
          if (summary !== undefined) {
            useReviewStore.getState().bindScene(fileName, summary)
          }
        }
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
      isSceneLoaded: () => usePointCloudViewerStore.getState().scene?.kind === 'point_cloud',
      getSceneKind: () => usePointCloudViewerStore.getState().scene?.kind ?? null,
      addCuboid: () => {
        const scene = usePointCloudViewerStore.getState().scene
        if (scene === null || scene.kind === 'point_cloud') {
          useCuboidAnnotationStore.getState().addCuboid(createDefaultCuboid(scene))
        }
      },
      removeSelectedCuboid: () => {
        const { selectedId, removeCuboid } = useCuboidAnnotationStore.getState()
        if (selectedId !== null) {
          removeCuboid(selectedId)
        }
      },
      duplicateSelectedCuboid: () => {
        const { selectedId, duplicateCuboid } = useCuboidAnnotationStore.getState()
        if (selectedId !== null) {
          duplicateCuboid(selectedId)
        }
      },
      applyCameraPreset: (preset: ShortcutCameraPreset) => {
        useCameraPresetsStore.getState().requestCameraPreset(preset)
      },
      toggleMeasureMode: () => {
        useMeasureDistanceStore.getState().toggleMeasureMode()
      },
      escapeMeasureMode: () => {
        const measureState = useMeasureDistanceStore.getState()
        if (!measureState.isActive) {
          return false
        }
        if (measureState.pointA !== null) {
          measureState.resetMeasurement()
        } else {
          measureState.toggleMeasureMode()
        }
        return true
      },
      setTransformMode: (mode: ShortcutTransformMode) => {
        useCuboidAnnotationStore.getState().setTransformMode(mode)
      },
      setImageTool: (tool: ShortcutImageTool) => {
        useImageAnnotationStore.getState().setTool(tool)
      },
      completeImageDraft: () => {
        const scene = usePointCloudViewerStore.getState().scene
        if (scene?.kind === 'image') {
          useImageAnnotationStore.getState().completeDraft(scene)
        }
      },
      removeLastImageDraftPoint: () => {
        const state = useImageAnnotationStore.getState()
        const draft = state.draft
        if (draft === null || draft.type === 'rect') {
          return
        }
        if (draft.points.length <= 1) {
          state.cancelDraft()
        } else {
          state.setDraft({ ...draft, points: draft.points.slice(0, -1) })
        }
      },
      cancelImageDraft: () => {
        useImageAnnotationStore.getState().cancelDraft()
      },
      removeSelectedImage: () => {
        const { selectedId, removeObject } = useImageAnnotationStore.getState()
        if (selectedId !== null) {
          removeObject(selectedId)
        }
      },
      clearSelection: () => {
        if (usePointCloudViewerStore.getState().scene?.kind === 'image') {
          useImageAnnotationStore.getState().selectObject(null)
        } else {
          useCuboidAnnotationStore.getState().selectCuboid(null)
        }
      },
      undo: () => {
        if (usePointCloudViewerStore.getState().scene?.kind === 'image') {
          useImageAnnotationStore.getState().undo()
        } else {
          useCuboidAnnotationStore.getState().undo()
        }
      },
      redo: () => {
        if (usePointCloudViewerStore.getState().scene?.kind === 'image') {
          useImageAnnotationStore.getState().redo()
        } else {
          useCuboidAnnotationStore.getState().redo()
        }
      },
    }),
    []
  )

  useAnnotationKeyboardShortcuts(shortcutHandlers)

  const sessionActions = {
    resetCuboidMarkup,
    resetImageMarkup: () => {
      useImageAnnotationStore.getState().clearAll()
    },
    setScene,
    clearScene,
    restoreAnnotationsForScene: (fileName: string) =>
      restoreSceneAnnotations(fileName, {
        replaceCuboids: (cuboids) => {
          useCuboidAnnotationStore.getState().replaceCuboids(cuboids)
        },
        replaceImageAnnotations: (snapshot) => {
          useImageAnnotationStore.getState().replaceAll(snapshot)
        },
      }),
  }

  async function handleSceneParsed(scene: SceneData, fileName: string): Promise<void> {
    useExpectedSceneFileStore.getState().clear()
    let restoreResult: Promise<boolean | null> | undefined
    runWithAnnotationAutosaveSuppressed(() => {
      useAnnotationSaveStatusStore.getState().reset()
      restoreResult = applySuccessfulSceneImport(scene, fileName, sessionActions)
    })
    bindReviewScene(fileName)
    openEditor()
    if (scene.kind === 'image') {
      // Только 404 (document === null) разрешает первичное сохранение новой сцены.
      // Существующий документ, устаревший restore и ошибка загрузки сохранение запрещают.
      if ((await restoreResult) === false) {
        await autosaveOptions.persistAnnotations(fileName, { kind: 'image', objects: [], tags: [] })
      }
      const pixelWarning = getImagePixelWarning(scene.width, scene.height)
      if (pixelWarning !== null) {
        useToastStore.getState().showToast('info', pixelWarning)
      }
    } else {
      void restoreResult?.catch(() => {
        showErrorMessage('Не удалось загрузить сохранённые аннотации сцены')
      })
    }
  }

  // Server-side сцена скачивается с backend, идентичность — sceneKey.
  async function handleOpenHfScene(target: OpenHfSceneTarget): Promise<void> {
    setHfOpenMessage('Загрузка файла...')
    try {
      const file = await fetchSceneCloudFile(target.id, target.fileName)
      let scene: SceneData
      if (target.kind === 'image') {
        scene = await decodeImageFile(file)
      } else {
        const pointCloud = await parsePointCloudFile(file, {
          onProgress: (progress) => {
            setHfOpenMessage(formatImportProgressMessage(progress))
          },
        })
        scene = { kind: 'point_cloud', ...pointCloud }
      }
      await handleSceneParsed(scene, target.sceneKey)
    } catch (error) {
      if (!isPointCloudImportCancelledError(error)) {
        showErrorMessage(error instanceof Error ? error.message : 'Не удалось открыть сцену')
      }
    } finally {
      setHfOpenMessage(null)
    }
  }

  function handleCloudImportFailed(): void {
    runWithAnnotationAutosaveSuppressed(() => {
      useAnnotationSaveStatusStore.getState().reset()
      applyFailedSceneImport(sessionActions)
    })
    useReviewStore.getState().reset()
  }

  const [isSidebarVisible, setIsSidebarVisible] = useState(true)
  // Статус открытия HF-сцены (issue #110): null — импорта нет.
  const [hfOpenMessage, setHfOpenMessage] = useState<string | null>(null)

  const {
    status: importStatus,
    message: importMessage,
    progress: importProgress,
    isDragOver: isImportDragOver,
    setFileInputNode,
    openFilePicker,
    cancelImport: cancelCloudImport,
    handleInputChange: handleImportInputChange,
    handleDrop: handleImportDrop,
    handleDragOver: handleImportDragOver,
    handleDragLeave: handleImportDragLeave,
  } = useSceneFileImport({
    onSceneParsed: handleSceneParsed,
    onImportError: handleCloudImportFailed,
    getExpectedFileName: () => useExpectedSceneFileStore.getState().expectedFileName,
    onUnexpectedFile: () => {
      useExpectedSceneFileStore.getState().clear()
    },
  })

  function handleAddCuboid(): void {
    const scene = usePointCloudViewerStore.getState().scene
    if (scene === null || scene.kind === 'point_cloud') {
      useCuboidAnnotationStore.getState().addCuboid(createDefaultCuboid(scene))
    }
  }

  if (view === 'login') {
    return <LoginView />
  }

  if (authStatus !== 'authenticated') {
    return (
      <main className="flex h-screen items-center justify-center bg-base text-fg">
        <p role="status" className="text-sm text-muted">
          Проверка сессии…
        </p>
      </main>
    )
  }

  return (
    <main className="flex h-screen flex-col bg-base text-fg">
      <AppHeader
        isSidebarVisible={isSidebarVisible}
        onToggleSidebar={() => {
          setIsSidebarVisible((visible) => !visible)
        }}
        view={view}
        onToggleView={() => {
          if (useAppViewStore.getState().view === 'editor') {
            void useSceneLibraryStore.getState().refresh()
            openLibrary()
          } else {
            openEditor()
          }
        }}
      />
      {view === 'library' ? (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <SceneLibraryPage
            onPickFile={openFilePicker}
            onOpenHfScene={(target) => void handleOpenHfScene(target)}
          />
          {hfOpenMessage !== null ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-base/80">
              <p role="status" className="text-sm text-muted">
                {hfOpenMessage}
              </p>
            </div>
          ) : null}
          <input
            id="point-cloud-file-input"
            ref={setFileInputNode}
            type="file"
            accept=".pcd,.ply,.las,.laz,.jpg,.jpeg,.png,.webp"
            className="hidden"
            aria-label="Выбрать файл сцены"
            onChange={(event) => void handleImportInputChange(event)}
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div
            className={`relative min-w-0 flex-1 ${
              isImportDragOver ? 'ring-2 ring-inset ring-accent' : ''
            }`}
            onDrop={(event) => void handleImportDrop(event)}
            onDragOver={handleImportDragOver}
            onDragLeave={handleImportDragLeave}
          >
            {pointCloudSceneData?.kind === 'image' ? (
              <ImageEditor
                scene={pointCloudSceneData}
                fileName={usePointCloudViewerStore.getState().fileName ?? 'изображение'}
              />
            ) : (
              <>
                <PointCloudViewer />
                <ViewerToolbar
                  disabled={pointCloudSceneData?.kind !== 'point_cloud'}
                  onAddCuboid={handleAddCuboid}
                />
              </>
            )}
            {/* Overlay виден и поверх загруженной сцены: повторный импорт (дроп
                нового файла) иначе шёл бы секундами без индикации и отмены. */}
            {pointCloudSceneData === null || importStatus === 'loading' ? (
              <ImportPointCloudOverlay
                status={importStatus}
                message={importMessage}
                progress={importProgress}
                onPickFile={openFilePicker}
                onCancel={cancelCloudImport}
              />
            ) : null}
            <input
              id="point-cloud-file-input"
              ref={setFileInputNode}
              type="file"
              accept=".pcd,.ply,.las,.laz,.jpg,.jpeg,.png,.webp"
              className="hidden"
              aria-label="Выбрать файл сцены"
              onChange={(event) => void handleImportInputChange(event)}
            />
          </div>
          {isSidebarVisible ? (
            pointCloudSceneData?.kind === 'image' ? (
              <ImageAnnotationSidebar />
            ) : (
              <CuboidAnnotationSidebar />
            )
          ) : null}
        </div>
      )}
      <AppStatusBar />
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
