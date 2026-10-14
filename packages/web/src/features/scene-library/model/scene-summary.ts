/** Строка реестра сцен — зеркало `SceneSummary` backend (camelCase, как в JSON). */
export interface SceneSummary {
  id: number
  sceneKey: string
  fileName: string
  format: string
  /** Шов под server-side источники; сейчас всегда 'local-file'. */
  source: string
  objectCount: number
  updatedAt: string
}
