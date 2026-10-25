import { afterEach, describe, expect, it, vi } from 'vitest'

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

  it('сообщает об ошибке декодирования на русском', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode failed')))

    await expect(decodeImageFile(new File(['x'], 'broken.png'))).rejects.toThrow(
      'Не удалось прочитать изображение'
    )
  })
})
