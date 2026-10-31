import type { SceneData } from '@/entities/scene'

export interface SceneImportSessionActions {
  resetCuboidMarkup: () => void
  resetImageMarkup: () => void
  setScene: (scene: SceneData, fileName: string) => void
  clearScene: () => void
  restoreAnnotationsForScene?: (fileName: string) => Promise<boolean | null>
}

/** Успешный импорт: новая сцена и сброс разметки предыдущей сессии. */
export function applySuccessfulSceneImport(
  scene: SceneData,
  fileName: string,
  actions: SceneImportSessionActions
): Promise<boolean | null> | undefined {
  actions.resetCuboidMarkup()
  actions.resetImageMarkup()
  actions.setScene(scene, fileName)
  return actions.restoreAnnotationsForScene?.(fileName)
}

/** Ошибка импорта: сброс разметки и очистка viewer. */
export function applyFailedSceneImport(actions: SceneImportSessionActions): void {
  actions.resetCuboidMarkup()
  actions.resetImageMarkup()
  actions.clearScene()
}
