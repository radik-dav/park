import { afterEach, describe, expect, it, vi } from 'vitest'

import * as imageFileImport from './import-image-file'
import { decodeImageFile, validateImageFile } from './import-image-file'

describe('importImageFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(['photo.jpg', 'photo.jpeg', 'photo.png', 'photo.webp', 'PHOTO.PNG'])(
    'принимает поддерживаемое изображение (%s)',
    (name) => {
      expect(validateImageFile(new File(['x'], name))).toBeNull()
    }
  )

  it('отклоняет неподдерживаемый формат', () => {
    expect(validateImageFile(new File(['x'], 'photo.bmp'))).toBe(
      'Поддерживаются только файлы .jpg, .jpeg, .png и .webp'
    )
  })

  it('применяет общий лимит размера файла', () => {
    const file = new File(['x'], 'large.png')
    Object.defineProperty(file, 'size', { value: 512 * 1024 * 1024 + 1 })

    expect(validateImageFile(file)).toBe('Размер файла превышает 512 МБ')
  })

  it('отклоняет oversized-файл до декодирования', async () => {
    const createImageBitmapMock = vi.fn()
    vi.stubGlobal('createImageBitmap', createImageBitmapMock)
    const file = new File(['x'], 'large.png')
    Object.defineProperty(file, 'size', { value: 512 * 1024 * 1024 + 1 })

    await expect(decodeImageFile(file)).rejects.toThrow('Размер файла превышает 512 МБ')
    expect(createImageBitmapMock).not.toHaveBeenCalled()
  })

  it('декодирует изображение и сохраняет его размеры', async () => {
    const bitmap = { width: 640, height: 480, close: vi.fn() } as unknown as ImageBitmap
    const createImageBitmapMock = vi.fn().mockResolvedValue(bitmap)
    vi.stubGlobal('createImageBitmap', createImageBitmapMock)
    const file = new File(['image'], 'photo.png', { type: 'image/png' })

    await expect(decodeImageFile(file)).resolves.toEqual({
      kind: 'image',
      image: bitmap,
      width: 640,
      height: 480,
    })
    expect(createImageBitmapMock).toHaveBeenCalledWith(file)
  })

  it('предупреждает только о изображениях крупнее 100 мегапикселей', () => {
    const getImagePixelWarning = Reflect.get(imageFileImport, 'getImagePixelWarning') as
      ((width: number, height: number) => string | null) | undefined
    expect(getImagePixelWarning).toBeTypeOf('function')
    expect(getImagePixelWarning?.(10_000, 10_000)).toBeNull()
    expect(getImagePixelWarning?.(100_000_001, 1)).toBe(
      'Изображение содержит более 100 мегапикселей: отображение может работать медленно'
    )
  })

  it('сообщает об ошибке декодирования на русском', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode failed')))

    await expect(decodeImageFile(new File(['x'], 'broken.png'))).rejects.toThrow(
      'Не удалось прочитать изображение'
    )
  })
})
