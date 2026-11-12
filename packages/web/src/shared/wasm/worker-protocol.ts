import type { PointCloudFormat, PointCloudLodNode } from '@/entities/point-cloud'

export interface ParseMemoryDiagnostics {
  wasmBytesBeforeRead: number | null
  wasmBytesAfterRead: number | null
  wasmBytesAfterParse: number | null
  workerHeapBytesAfterRead: number | null
  workerHeapBytesAfterParse: number | null
}

/**
 * Протокол worker-парсинга (issue #110, спека
 * docs/superpowers/specs/2026-10-22-worker-parsing-design.md).
 *
 * Main → worker: {@link ParseRequest}. Worker → main: {@link ParseWorkerResponse}.
 * Прогресс этапный: reading (детерминантный, по байтам) → parsing (индетерминантный);
 * шов под byte-level прогресс из WASM: парсер позже сможет присылать
 * `{ type: 'progress', stage: 'parsing', fraction }` без смены протокола.
 */
export type ImportProgress = { stage: 'reading'; fraction: number } | { stage: 'parsing' }

export interface ParseRequest {
  type: 'parse'
  file: File
}

export type ParseWorkerResponse =
  | { type: 'progress'; stage: 'reading'; fraction: number }
  | { type: 'progress'; stage: 'parsing' }
  | {
      type: 'result'
      format: PointCloudFormat
      positions: Float32Array
      overviewPositions: Float32Array
      lodNodes?: PointCloudLodNode[]
      memoryDiagnostics?: ParseMemoryDiagnostics
    }
  | { type: 'error'; message: string }
