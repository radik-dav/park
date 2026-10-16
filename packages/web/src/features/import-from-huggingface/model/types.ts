/**
 * Типы контрактов backend HuggingFace-импорта (зеркало `domain/huggingface.rs`,
 * ADR-012/013). camelCase-поля соответствуют serde-сериализации backend.
 */

export interface HfDatasetSummary {
  id: string
  author: string | null
  downloads: number
  tags: string[]
  lastModified: string | null
}

export interface HfTreeEntry {
  path: string
  /** Известные значения: 'file', 'directory'; остальные пропускаем как есть. */
  type: string
  size: number | null
  importable: boolean
}

export type ImportEvent =
  | { type: 'file_started'; filename: string; size: number | null }
  | { type: 'file_progress'; filename: string; bytes: number }
  | { type: 'file_completed'; filename: string; sceneId: number }
  | { type: 'import_done'; total: number }
  | { type: 'error'; filename: string | null; message: string }
