import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { PointCloudScene } from '@/entities/point-cloud'

const parsedScene: PointCloudScene = {
  format: 'pcd',
  positions: new Float32Array([1, 2, 3]),
}

function createFile(): File {
  return {
    name: 'scene.pcd',
    arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
  } as unknown as File
}

describe('parsePointCloudFile', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('инициализирует wasm модуль и парсит файл', async () => {
    const initMock = vi.fn(() => Promise.resolve(undefined))
    const parseMock = vi.fn(() => parsedScene)

    vi.doMock('@pca/wasm', () => ({
      default: initMock,
      parse_point_cloud: parseMock,
    }))

    const { parsePointCloudFile } = await import('./point-cloud-parser')
    const result = await parsePointCloudFile(createFile())

    expect(initMock).toHaveBeenCalledTimes(1)
    expect(parseMock).toHaveBeenCalledTimes(1)
    expect(result).toEqual(parsedScene)
  })

  it('возвращает ошибку инициализации если parse функция отсутствует', async () => {
    vi.doMock('@pca/wasm', () => ({
      default: vi.fn(() => Promise.resolve(undefined)),
    }))

    const { parsePointCloudFile } = await import('./point-cloud-parser')

    await expect(parsePointCloudFile(createFile())).rejects.toThrow(
      'Не удалось инициализировать WASM-модуль парсера'
    )
  })
})
