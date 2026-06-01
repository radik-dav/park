import type { PointCloudScene } from '@/entities/point-cloud'

export interface SceneImportSessionActions {
  resetCuboidMarkup: () => void
  setScene: (scene: PointCloudScene, fileName: string) => void
  clearScene: () => void
  restoreAnnotationsForScene?: (fileName: string) => void
}

/** Успешный импорт: новая сцена и сброс cuboid-разметки предыдущей сессии. */
export function applySuccessfulSceneImport(
  scene: PointCloudScene,
  fileName: string,
  actions: SceneImportSessionActions
): void {
  actions.resetCuboidMarkup()
  actions.setScene(scene, fileName)
  actions.restoreAnnotationsForScene?.(fileName)
}

/** Ошибка импорта: сброс разметки и очистка viewer. */
export function applyFailedSceneImport(actions: SceneImportSessionActions): void {
  actions.resetCuboidMarkup()
  actions.clearScene()
}
