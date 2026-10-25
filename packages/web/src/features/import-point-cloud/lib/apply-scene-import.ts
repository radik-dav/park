import type { SceneData } from '@/entities/scene'

export interface SceneImportSessionActions {
  resetCuboidMarkup: () => void
  setScene: (scene: SceneData, fileName: string) => void
  clearScene: () => void
  restoreAnnotationsForScene?: (fileName: string) => Promise<boolean | null>
}

/** Успешный импорт: новая сцена и сброс cuboid-разметки предыдущей сессии. */
export function applySuccessfulSceneImport(
  scene: SceneData,
  fileName: string,
  actions: SceneImportSessionActions
): Promise<boolean | null> | undefined {
  actions.resetCuboidMarkup()
  actions.setScene(scene, fileName)
  return actions.restoreAnnotationsForScene?.(fileName)
}

/** Ошибка импорта: сброс разметки и очистка viewer. */
export function applyFailedSceneImport(actions: SceneImportSessionActions): void {
  actions.resetCuboidMarkup()
  actions.clearScene()
}
