import { MAX_POINT_CLOUD_FILE_SIZE_BYTES } from '@pca/shared'

import type { ImportProgress } from '@/shared/wasm/worker-protocol'

export type ImportStatus = 'idle' | 'loading' | 'success' | 'error'

/** Текст overlay для текущего этапа импорта (issue #110). */
export function formatImportProgressMessage(progress: ImportProgress): string {
  if (progress.stage === 'reading') {
    return `Чтение файла… ${String(Math.round(progress.fraction * 100))}%`
  }
  return 'Обработка облака точек…'
}

const SUPPORTED_EXTENSIONS = ['.pcd', '.ply', '.las', '.laz'] as const

export { MAX_POINT_CLOUD_FILE_SIZE_BYTES }

export function validatePointCloudFile(file: File): string | null {
  const lowerName = file.name.toLowerCase()
  const hasSupportedExtension = SUPPORTED_EXTENSIONS.some((extension) =>
    lowerName.endsWith(extension)
  )

  if (!hasSupportedExtension) {
    return 'Поддерживаются только файлы .pcd, .ply, .las и .laz'
  }

  if (file.size > MAX_POINT_CLOUD_FILE_SIZE_BYTES) {
    const maxMb = Math.floor(MAX_POINT_CLOUD_FILE_SIZE_BYTES / (1024 * 1024))
    return `Размер файла превышает ${String(maxMb)} МБ`
  }

  return null
}
