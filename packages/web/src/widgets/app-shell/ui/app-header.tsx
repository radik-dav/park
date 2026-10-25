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

import { useAuthStore } from '@/features/auth'
import { ReviewControls } from '@/features/review-workflow'
import { ExportAnnotationButton } from '@/features/export-annotation'
import { ExportKittiButton } from '@/features/export-kitti'
import { ExportNuscenesButton } from '@/features/export-nuscenes'
import { CameraPresetButtons } from '@/features/camera-presets'
import { MeasureDistanceButton } from '@/features/measure-distance'
import { ThemeToggleButton } from '@/features/theme'
import { IconButton } from '@/shared/ui/icon-button'
import { ToolbarDivider } from '@/shared/ui/toolbar'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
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
  const sceneKind = usePointCloudViewerStore((state) => state.scene?.kind)
  const undo = useCuboidAnnotationStore((state) => state.undo)
  const redo = useCuboidAnnotationStore((state) => state.redo)
  const canUndo = useCuboidAnnotationStore((state) => state.undoStack.length > 0)
  const canRedo = useCuboidAnnotationStore((state) => state.redoStack.length > 0)
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-edge bg-surface px-3">
      <div className="flex min-w-0 items-center gap-2">
        <h1 className="truncate text-sm font-semibold">Приложение разметки облаков точек</h1>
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
        <ExportAnnotationButton />
        <ExportKittiButton />
        <ExportNuscenesButton />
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
            void logout()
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
