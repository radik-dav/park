import type { ReactElement } from 'react'

import { pointCount } from '@/entities/point-cloud'
import { AnnotationSaveStatus } from '@/features/autosave-annotations'
import { StatusBar, StatusBarItem } from '@/shared/ui/status-bar'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

export function AppStatusBar(): ReactElement {
  const scene = usePointCloudViewerStore((state) => state.scene)
  const fileName = usePointCloudViewerStore((state) => state.fileName)
  const cuboidsCount = useCuboidAnnotationStore((state) => state.cuboids.length)

  return (
    <StatusBar>
      <StatusBarItem>{fileName ?? 'Сцена не загружена'}</StatusBarItem>
      {scene !== null ? (
        <>
          <StatusBarItem>Формат: {scene.format}</StatusBarItem>
          <StatusBarItem>Точек: {pointCount(scene)}</StatusBarItem>
        </>
      ) : null}
      <StatusBarItem>Боксы: {cuboidsCount}</StatusBarItem>
      <span className="ml-auto">
        <AnnotationSaveStatus />
      </span>
    </StatusBar>
  )
}
