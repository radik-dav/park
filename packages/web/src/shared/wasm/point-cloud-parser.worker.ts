import type { PointCloudScene } from '@/entities/point-cloud'

import { readWorkerHeapBytes } from './parse-memory-diagnostics'
import { getWasmModule, mapUnknownError } from './wasm-module'
import type { ParseRequest, ParseWorkerResponse } from './worker-protocol'

/**
 * Module-worker парсинга облаков точек (issue #110): WASM-инстанс живёт здесь,
 * main thread не трогает WASM вовсе (кроме fallback без Worker). Чтение файла
 * идёт чанками через file.stream() с честным процентом фазы reading; результат
 * уходит в main zero-copy (transfer буферов positions и overviewPositions).
 *
 * tsconfig не подключает lib "WebWorker" (конфликты глобальных типов с DOM),
 * поэтому scope типизирован минимальным структурным интерфейсом.
 */
interface ParserWorkerScope {
  onmessage: ((event: MessageEvent<ParseRequest>) => void) | null
  postMessage: (message: ParseWorkerResponse, transfer?: Transferable[]) => void
}

const workerScope = self as unknown as ParserWorkerScope

/** Минимальный интервал между progress-сообщениями фазы reading (мс). */
const PROGRESS_POST_INTERVAL_MS = 100

function post(message: ParseWorkerResponse, transfer?: Transferable[]): void {
  if (transfer === undefined) {
    workerScope.postMessage(message)
  } else {
    workerScope.postMessage(message, transfer)
  }
}

function postReadingProgress(fraction: number): void {
  post({ type: 'progress', stage: 'reading', fraction })
}

/** Читает файл целиком, шлёт прогресс reading по факту прочитанных байт. */
async function readFileWithProgress(file: File): Promise<Uint8Array> {
  postReadingProgress(0)

  // Запасной путь (старые движки без File.stream в worker): прогресс 0→1 скачком.
  if (typeof file.stream !== 'function') {
    const bytes = new Uint8Array(await file.arrayBuffer())
    postReadingProgress(1)
    return bytes
  }

  const total = file.size
  const bytes = new Uint8Array(total)
  let offset = 0
  // Чанки File.stream() мелкие (~64 КБ): без троттлинга тысячи progress-
  // сообщений ставят main thread в очередь из setState-рендеров и UI фризится
  // сильнее, чем от самого парсинга. Шлём не чаще, чем раз в 100 мс.
  let lastProgressPostedAt = Date.now()
  const reader = file.stream().getReader()

  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    bytes.set(value, offset)
    offset += value.length
    const now = Date.now()
    if (now - lastProgressPostedAt >= PROGRESS_POST_INTERVAL_MS) {
      lastProgressPostedAt = now
      postReadingProgress(total > 0 ? offset / total : 1)
    }
  }

  postReadingProgress(1)
  return bytes
}

async function handleParse(request: ParseRequest): Promise<void> {
  try {
    const wasmModule = await getWasmModule()
    const wasmBytesBeforeRead = wasmModule.wasmMemoryBytes()
    const bytes = await readFileWithProgress(request.file)
    const wasmBytesAfterRead = wasmModule.wasmMemoryBytes()
    const workerHeapBytesAfterRead = readWorkerHeapBytes()
    post({ type: 'progress', stage: 'parsing' })
    const scene: PointCloudScene = wasmModule.parse_point_cloud(request.file.name, bytes)
    const memoryDiagnostics = {
      wasmBytesBeforeRead,
      wasmBytesAfterRead,
      wasmBytesAfterParse: wasmModule.wasmMemoryBytes(),
      workerHeapBytesAfterRead,
      workerHeapBytesAfterParse: readWorkerHeapBytes(),
    }
    post(
      {
        type: 'result',
        format: scene.format,
        positions: scene.positions,
        overviewPositions: scene.overviewPositions,
        ...(scene.lodNodes === undefined ? {} : { lodNodes: scene.lodNodes }),
        memoryDiagnostics,
      },
      [scene.positions.buffer, scene.overviewPositions.buffer]
    )
  } catch (error: unknown) {
    post({ type: 'error', message: mapUnknownError(error).message })
  }
}

workerScope.onmessage = (event: MessageEvent<ParseRequest>) => {
  void handleParse(event.data)
}
