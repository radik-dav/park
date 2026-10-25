import type { SceneStatus } from '@/entities/scene'

/** Строка реестра сцен — зеркало `SceneSummary` backend (camelCase, как в JSON). */
export interface SceneSummary {
  id: number
  sceneKey: string
  fileName: string
  format: string
  kind: 'point_cloud' | 'image'
  /** Источник сцены: 'local-file' (выбор с диска) | 'huggingface' (облако с backend). */
  source: string
  objectCount: number
  /** Статус review workflow (issue #59). */
  status: SceneStatus
  updatedAt: string
}
