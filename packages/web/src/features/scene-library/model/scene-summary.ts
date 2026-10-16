/** Строка реестра сцен — зеркало `SceneSummary` backend (camelCase, как в JSON). */
export interface SceneSummary {
  id: number
  sceneKey: string
  fileName: string
  format: string
  /** Источник сцены: 'local-file' (выбор с диска) | 'huggingface' (облако с backend). */
  source: string
  objectCount: number
  updatedAt: string
}
