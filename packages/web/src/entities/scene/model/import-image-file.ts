import { MAX_IMAGE_FILE_SIZE_BYTES } from '@pca/shared'

import type { ImageSceneData } from '@/entities/scene'

const SUPPORTED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const
const IMAGE_PIXEL_WARNING_THRESHOLD = 100_000_000

export function getImagePixelWarning(width: number, height: number): string | null {
  return width * height > IMAGE_PIXEL_WARNING_THRESHOLD
    ? 'Изображение содержит более 100 мегапикселей: отображение может работать медленно'
    : null
}

export function validateImageFile(file: File): string | null {
  const lowerName = file.name.toLowerCase()
  const hasSupportedExtension = SUPPORTED_IMAGE_EXTENSIONS.some((extension) =>
    lowerName.endsWith(extension)
  )
  if (!hasSupportedExtension) {
    return 'Поддерживаются только файлы .jpg, .jpeg, .png и .webp'
  }
  if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
    return 'Размер файла превышает 512 МБ'
  }
  return null
}

export async function decodeImageFile(file: File): Promise<ImageSceneData> {
  const validationError = validateImageFile(file)
  if (validationError !== null) {
    throw new Error(validationError)
  }

  try {
    const image = await createImageBitmap(file)
    return { kind: 'image', image, width: image.width, height: image.height }
  } catch {
    throw new Error('Не удалось прочитать изображение')
  }
}
