/**
 * Жёсткий лимит размера облака точек при импорте (браузер + WASM-парсер).
 * То же число должно использоваться в `packages/wasm` (`MAX_FILE_SIZE_BYTES`).
 */
export const MAX_POINT_CLOUD_FILE_SIZE_BYTES = 512 * 1024 * 1024

/** Лимит импортируемого изображения; число согласовано с лимитом облаков точек. */
export const MAX_IMAGE_FILE_SIZE_BYTES = MAX_POINT_CLOUD_FILE_SIZE_BYTES

/**
 * Бюджет точек обзорного LOD (ADR-023): сцены больше бюджета рендерятся
 * октри-выборкой `overviewPositions`, сцены ≤ бюджета — полным буфером.
 * То же число должно использоваться в `packages/wasm`
 * (`POINT_CLOUD_OVERVIEW_POINT_BUDGET`).
 */
export const POINT_CLOUD_OVERVIEW_POINT_BUDGET = 2_000_000

/** Максимальное число точек, одновременно выбранных progressive LOD для рендера. */
export const POINT_CLOUD_RENDER_POINT_BUDGET = 2_000_000

/** Бюджет render-префиксов всех active/pending/inactive чанков в GPU-кэше. */
export const POINT_CLOUD_LOD_CACHE_POINT_BUDGET = 4_000_000
