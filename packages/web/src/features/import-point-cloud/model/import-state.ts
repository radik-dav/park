export type ImportStatus = 'idle' | 'loading' | 'success' | 'error'

const SUPPORTED_EXTENSIONS = ['.pcd', '.ply'] as const
export const MAX_POINT_CLOUD_FILE_SIZE_BYTES = 50 * 1024 * 1024

export function validatePointCloudFile(file: File): string | null {
  const lowerName = file.name.toLowerCase()
  const hasSupportedExtension = SUPPORTED_EXTENSIONS.some((extension) =>
    lowerName.endsWith(extension)
  )

  if (!hasSupportedExtension) {
    return 'Поддерживаются только файлы .pcd и .ply'
  }

  if (file.size > MAX_POINT_CLOUD_FILE_SIZE_BYTES) {
    return 'Размер файла превышает 50 МБ'
  }

  return null
}
