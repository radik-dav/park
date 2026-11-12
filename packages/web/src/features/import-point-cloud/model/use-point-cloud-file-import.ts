import type { PointCloudScene } from '@/entities/point-cloud'

import {
  useSceneFileImport,
  type SceneFileImport,
  type UseSceneFileImportOptions,
} from './use-scene-file-import'

export interface UsePointCloudFileImportOptions {
  onSceneParsed: (scene: PointCloudScene, fileName: string) => void
  onImportError?: (() => void) | undefined
  /** Если задано — выбранный файл обязан называться именно так. */
  getExpectedFileName?: (() => string | null) | undefined
  onUnexpectedFile?: ((expectedName: string, actualName: string) => void) | undefined
}

export type PointCloudFileImport = SceneFileImport

/** Обратная совместимость публичного API; реализация общая с image-импортом. */
export function usePointCloudFileImport(
  options: UsePointCloudFileImportOptions
): PointCloudFileImport {
  const sceneOptions: UseSceneFileImportOptions = {
    ...options,
    onSceneParsed: (scene, fileName) => {
      if (scene.kind === 'point_cloud') {
        options.onSceneParsed(
          {
            format: scene.format,
            positions: scene.positions,
            overviewPositions: scene.overviewPositions,
            ...(scene.lodNodes === undefined ? {} : { lodNodes: scene.lodNodes }),
          },
          fileName
        )
      }
    },
  }
  return useSceneFileImport(sceneOptions)
}
