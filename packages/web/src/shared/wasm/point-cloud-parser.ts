import type { PointCloudScene } from '@/entities/point-cloud'

import { publishParseMemoryDiagnostics } from '../perf/point-cloud-perf-debug'
import { getWasmModule, mapUnknownError } from './wasm-module'
import type {
  ImportProgress,
  ParseMemoryDiagnostics,
  ParseRequest,
  ParseWorkerResponse,
} from './worker-protocol'

export type { ImportProgress } from './worker-protocol'

/**
 * Фасад парсинга облаков точек (issue #110): основной путь — module-worker
 * (`point-cloud-parser.worker.ts`), WASM грузится внутри worker'а, результат
 * приходит zero-copy (transferable buffer). Если Worker недоступен (jsdom,
 * старые движки) — прежний синхронный путь в main thread.
 *
 * Worker — singleton с переиспользованием (WASM-инстанс остаётся тёплым);
 * одновременно активен не более одного парсинга: новый вызов или
 * {@link cancelPointCloudImport} терминируют worker и пересоздают его на
 * следующий импорт.
 */
const PARSE_FILE_ERROR_MESSAGE = 'Ошибка парсинга файла облака точек'
const IMPORT_CANCELLED_MESSAGE = 'Импорт отменён'

export class PointCloudImportCancelledError extends Error {
  constructor() {
    super(IMPORT_CANCELLED_MESSAGE)
    this.name = 'PointCloudImportCancelledError'
  }
}

export function isPointCloudImportCancelledError(error: unknown): boolean {
  return error instanceof PointCloudImportCancelledError
}

export interface ParsePointCloudFileOptions {
  onProgress?: ((progress: ImportProgress) => void) | undefined
}

interface PendingParse {
  resolve: (scene: PointCloudScene) => void
  reject: (error: Error) => void
  onProgress: ((progress: ImportProgress) => void) | undefined
}

let activeWorker: Worker | null = null
let pendingParse: PendingParse | null = null
let lastParseMemoryDiagnostics: ParseMemoryDiagnostics | null = null

function setLastParseMemoryDiagnostics(value: ParseMemoryDiagnostics | null): void {
  lastParseMemoryDiagnostics = value
  publishParseMemoryDiagnostics(lastParseMemoryDiagnostics)
}

export function getLastParseMemoryDiagnostics(): ParseMemoryDiagnostics | null {
  return lastParseMemoryDiagnostics === null ? null : { ...lastParseMemoryDiagnostics }
}

function terminateActiveWorker(error: Error): void {
  setLastParseMemoryDiagnostics(null)
  const pending = pendingParse
  pendingParse = null
  if (activeWorker !== null) {
    activeWorker.onmessage = null
    activeWorker.onerror = null
    activeWorker.terminate()
    activeWorker = null
  }
  pending?.reject(error)
}

/** Отменяет активный импорт (если есть): промис отклоняется «Импорт отменён». */
export function cancelPointCloudImport(): void {
  terminateActiveWorker(new PointCloudImportCancelledError())
}

function handleWorkerMessage(message: ParseWorkerResponse): void {
  const pending = pendingParse
  if (pending === null) {
    return
  }

  switch (message.type) {
    case 'progress':
      pending.onProgress?.(
        message.stage === 'reading'
          ? { stage: 'reading', fraction: message.fraction }
          : { stage: 'parsing' }
      )
      break
    case 'result':
      // Worker остаётся живым и тёплым для следующего импорта.
      pendingParse = null
      setLastParseMemoryDiagnostics(message.memoryDiagnostics ?? null)
      pending.resolve({
        format: message.format,
        positions: message.positions,
        overviewPositions: message.overviewPositions,
        ...(message.lodNodes === undefined ? {} : { lodNodes: message.lodNodes }),
      })
      break
    case 'error':
      // После ошибки worker пересоздаём: его состояние больше не доверяем.
      terminateActiveWorker(
        new Error(message.message.length > 0 ? message.message : PARSE_FILE_ERROR_MESSAGE)
      )
      break
  }
}

function ensureWorker(): Worker {
  if (activeWorker === null) {
    const worker = new Worker(new URL('./point-cloud-parser.worker.ts', import.meta.url), {
      type: 'module',
    })
    worker.onmessage = (event: MessageEvent<ParseWorkerResponse>) => {
      handleWorkerMessage(event.data)
    }
    worker.onerror = () => {
      terminateActiveWorker(new Error(PARSE_FILE_ERROR_MESSAGE))
    }
    activeWorker = worker
  }
  return activeWorker
}

/** Синхронный fallback без Worker: прежний путь с WASM в main thread. */
async function parsePointCloudFileSync(file: File): Promise<PointCloudScene> {
  const wasmModule = await getWasmModule()
  const bytes = new Uint8Array(await file.arrayBuffer())

  try {
    return wasmModule.parse_point_cloud(file.name, bytes)
  } catch (error: unknown) {
    throw mapUnknownError(error)
  }
}

export async function parsePointCloudFile(
  file: File,
  options?: ParsePointCloudFileOptions
): Promise<PointCloudScene> {
  setLastParseMemoryDiagnostics(null)
  if (typeof Worker === 'undefined') {
    return parsePointCloudFileSync(file)
  }

  // Новый импорт автоматически отменяет незавершённый предыдущий.
  if (pendingParse !== null) {
    terminateActiveWorker(new PointCloudImportCancelledError())
  }

  const worker = ensureWorker()
  return new Promise<PointCloudScene>((resolve, reject) => {
    pendingParse = { resolve, reject, onProgress: options?.onProgress }
    const request: ParseRequest = { type: 'parse', file }
    try {
      worker.postMessage(request)
    } catch (error: unknown) {
      // Синхронный throw (например, файл не клонируется): не оставляем
      // висеть pendingParse и мёртвый worker.
      terminateActiveWorker(mapUnknownError(error))
    }
  })
}
