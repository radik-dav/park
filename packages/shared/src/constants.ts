/**
 * Жёсткий лимит размера облака точек при импорте (браузер + WASM-парсер).
 * То же число должно использоваться в `packages/wasm` (`MAX_FILE_SIZE_BYTES`).
 */
export const MAX_POINT_CLOUD_FILE_SIZE_BYTES = 512 * 1024 * 1024
