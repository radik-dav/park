import type { PointCloudScene } from '@/entities/point-cloud'

const PARSE_FILE_ERROR_MESSAGE = 'Ошибка парсинга файла облака точек'
const WASM_INIT_ERROR_MESSAGE = 'Не удалось инициализировать WASM-модуль парсера'

interface WasmPointCloudModule {
  parse_point_cloud: (fileName: string, bytes: Uint8Array) => PointCloudScene
}

interface WasmInitModule {
  default: (
    input?: RequestInfo | URL | Response | BufferSource | WebAssembly.Module
  ) => Promise<unknown>
}

let wasmModulePromise: Promise<WasmPointCloudModule> | null = null

function mapUnknownError(error: unknown): Error {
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

async function getWasmModule(): Promise<WasmPointCloudModule> {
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

export async function parsePointCloudFile(file: File): Promise<PointCloudScene> {
  const wasmModule = await getWasmModule()
  const bytes = new Uint8Array(await file.arrayBuffer())

  try {
    return wasmModule.parse_point_cloud(file.name, bytes)
  } catch (error: unknown) {
    throw mapUnknownError(error)
  }
}
