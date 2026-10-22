import type { PointCloudScene } from '@/entities/point-cloud'

/**
 * Загрузчик WASM-модуля парсера. Используется и worker'ом (основной путь,
 * issue #110), и main-thread fallback'ом (когда Worker недоступен). Инстанс
 * кэшируется в рамках своего realm'а: в worker и в main — раздельно.
 */
const PARSE_FILE_ERROR_MESSAGE = 'Ошибка парсинга файла облака точек'
const WASM_INIT_ERROR_MESSAGE = 'Не удалось инициализировать WASM-модуль парсера'

export interface WasmPointCloudModule {
  parse_point_cloud: (fileName: string, bytes: Uint8Array) => PointCloudScene
}

interface WasmInitModule {
  default: (
    input?: RequestInfo | URL | Response | BufferSource | WebAssembly.Module
  ) => Promise<unknown>
}

let wasmModulePromise: Promise<WasmPointCloudModule> | null = null

export function mapUnknownError(error: unknown): Error {
  if (error instanceof Error) {
    return error
  }

  if (typeof error === 'string' && error.length > 0) {
    return new Error(error)
  }

  return new Error(PARSE_FILE_ERROR_MESSAGE)
}

async function loadWasmModule(): Promise<WasmPointCloudModule> {
  const importedModule: unknown = await import('@pca/wasm')
  const moduleRecord = importedModule as Record<string, unknown>
  const parseFunction = moduleRecord['parse_point_cloud']

  if (typeof parseFunction !== 'function') {
    throw new Error(WASM_INIT_ERROR_MESSAGE)
  }

  const maybeInitModule = moduleRecord as Partial<WasmInitModule>
  if (typeof maybeInitModule.default === 'function') {
    await maybeInitModule.default()
  }

  return {
    parse_point_cloud: parseFunction as WasmPointCloudModule['parse_point_cloud'],
  }
}

export async function getWasmModule(): Promise<WasmPointCloudModule> {
  wasmModulePromise ??= loadWasmModule().catch((error: unknown) => {
    wasmModulePromise = null
    throw mapUnknownError(error)
  })

  try {
    return await wasmModulePromise
  } catch {
    throw new Error(WASM_INIT_ERROR_MESSAGE)
  }
}
