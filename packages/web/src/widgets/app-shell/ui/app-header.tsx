import {
  Library,
  LogOut,
  PanelRight,
  PanelRightClose,
  PencilRuler,
  Redo2,
  Undo2,
} from 'lucide-react'
import type { ReactElement } from 'react'

import { useAnnotationClassesStore } from '@/features/annotation-classes'
import { useAuthStore } from '@/features/auth'
import { ReviewControls } from '@/features/review-workflow'
import { ExportAnnotationButton } from '@/features/export-annotation'
import { ExportCocoButton } from '@/features/export-coco'
import { ExportKittiButton } from '@/features/export-kitti'
import { ExportNuscenesButton } from '@/features/export-nuscenes'
import { ExportYoloButton } from '@/features/export-yolo'
import { CameraPresetButtons } from '@/features/camera-presets'
import { MeasureDistanceButton } from '@/features/measure-distance'
import { ThemeToggleButton } from '@/features/theme'
import { IconButton } from '@/shared/ui/icon-button'
import { useToastStore } from '@/shared/ui/toast'
import { ToolbarDivider } from '@/shared/ui/toolbar'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { useImageAnnotationStore } from '@/widgets/image-viewer'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

export interface AppHeaderProps {
  isSidebarVisible: boolean
  onToggleSidebar: () => void
  view: 'library' | 'editor'
  onToggleView: () => void
}

export function AppHeader({
  isSidebarVisible,
  onToggleSidebar,
  view,
  onToggleView,
}: AppHeaderProps): ReactElement {
  const fileName = usePointCloudViewerStore((state) => state.fileName)
  const scene = usePointCloudViewerStore((state) => state.scene)
  const sceneKind = scene?.kind
  const classes = useAnnotationClassesStore((state) => state.classes)
  const undoCuboid = useCuboidAnnotationStore((state) => state.undo)
  const redoCuboid = useCuboidAnnotationStore((state) => state.redo)
  const canUndoCuboid = useCuboidAnnotationStore((state) => state.undoStack.length > 0)
  const canRedoCuboid = useCuboidAnnotationStore((state) => state.redoStack.length > 0)
  const undoImage = useImageAnnotationStore((state) => state.undo)
  const redoImage = useImageAnnotationStore((state) => state.redo)
  const canUndoImage = useImageAnnotationStore((state) => state.undoStack.length > 0)
  const canRedoImage = useImageAnnotationStore((state) => state.redoStack.length > 0)
  const imageObjects = useImageAnnotationStore((state) => state.objects)
  const imageTags = useImageAnnotationStore((state) => state.tags)
  const undo = sceneKind === 'image' ? undoImage : undoCuboid
  const redo = sceneKind === 'image' ? redoImage : redoCuboid
  const canUndo = sceneKind === 'image' ? canUndoImage : canUndoCuboid
  const canRedo = sceneKind === 'image' ? canRedoImage : canRedoCuboid
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-edge bg-surface px-3">
      <div className="flex min-w-0 items-center gap-2">
        <h1 className="truncate text-sm font-semibold">ПАРК</h1>
        {fileName !== null ? <span className="truncate text-xs text-muted">{fileName}</span> : null}
        {view === 'editor' && fileName !== null && user !== null ? (
          <ReviewControls role={user.role} />
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <IconButton
          label={view === 'editor' ? 'Библиотека сцен' : 'К редактору'}
          onClick={onToggleView}
        >
          {view === 'editor' ? (
            <Library size={16} aria-hidden="true" />
          ) : (
            <PencilRuler size={16} aria-hidden="true" />
          )}
        </IconButton>
        <ToolbarDivider />
        <ExportAnnotationButton
          imageSnapshot={
            sceneKind === 'image' ? { objects: imageObjects, tags: imageTags } : undefined
          }
        />
        {scene?.kind === 'image' && fileName !== null ? (
          <>
            <ExportCocoButton
              fileName={fileName}
              width={scene.width}
              height={scene.height}
              classes={classes}
              snapshot={{ objects: imageObjects, tags: imageTags }}
            />
            <ExportYoloButton
              fileName={fileName}
              width={scene.width}
              height={scene.height}
              classes={classes}
              snapshot={{ objects: imageObjects, tags: imageTags }}
            />
          </>
        ) : null}
        {scene?.kind === 'point_cloud' ? (
          <>
            <ExportKittiButton />
            <ExportNuscenesButton />
          </>
        ) : null}
        <ToolbarDivider />
        <IconButton label="Отменить (Ctrl+Z)" disabled={!canUndo} onClick={undo}>
          <Undo2 size={16} aria-hidden="true" />
        </IconButton>
        <IconButton label="Повторить (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}>
          <Redo2 size={16} aria-hidden="true" />
        </IconButton>
        <ToolbarDivider />
        {sceneKind !== 'image' ? (
          <>
            <CameraPresetButtons />
            <MeasureDistanceButton />
          </>
        ) : null}
        <ToolbarDivider />
        <ThemeToggleButton />
        <ToolbarDivider />
        {user !== null ? (
          <span className="px-1 text-xs text-muted" title={`Роль: ${user.role}`}>
            {user.username}
          </span>
        ) : null}
        <IconButton
          label="Выйти"
          onClick={() => {
            // Ошибка logout (5xx/сеть) не сбрасывает локальное состояние (#149, спека §7).
            logout().catch((error: unknown) => {
              useToastStore
                .getState()
                .showToast(
                  'error',
                  error instanceof Error ? error.message : 'Не удалось выйти: повторите попытку'
                )
            })
          }}
        >
          <LogOut size={16} aria-hidden="true" />
        </IconButton>
        <ToolbarDivider />
        <IconButton
          label={isSidebarVisible ? 'Скрыть панель' : 'Показать панель'}
          aria-pressed={isSidebarVisible}
          onClick={onToggleSidebar}
        >
          {isSidebarVisible ? (
            <PanelRightClose size={16} aria-hidden="true" />
          ) : (
            <PanelRight size={16} aria-hidden="true" />
          )}
        </IconButton>
      </div>
    </header>
  )
}
