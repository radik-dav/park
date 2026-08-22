import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { PointCloudScene } from '@/entities/point-cloud'

import { ImportPointCloudPanel } from './import-point-cloud-panel'

const parsePointCloudFileMock = vi.fn<(file: File) => Promise<PointCloudScene>>()

vi.mock('@/shared/wasm/point-cloud-parser', () => ({
  parsePointCloudFile: (file: File) => parsePointCloudFileMock(file),
}))

describe('ImportPointCloudPanel', () => {
  beforeEach(() => {
    parsePointCloudFileMock.mockReset()
  })

  it('показывает loading и success при успешном парсинге', async () => {
    const onSceneParsed = vi.fn()
    parsePointCloudFileMock.mockResolvedValue({
      format: 'pcd',
      points: [{ x: 1, y: 2, z: 3 }],
    })

    render(<ImportPointCloudPanel onSceneParsed={onSceneParsed} />)

    const file = new File(['mock'], 'scene.pcd', { type: 'application/octet-stream' })
    const input = screen.getByLabelText('Выбрать файл облака точек')
    fireEvent.change(input, { target: { files: [file] } })

    expect(screen.getByText('Загрузка файла...')).toBeInTheDocument()

    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledTimes(1)
    })
    expect(onSceneParsed).toHaveBeenCalledWith(
      { format: 'pcd', points: [{ x: 1, y: 2, z: 3 }] },
      'scene.pcd'
    )
    expect(screen.getByText('Файл успешно загружен')).toBeInTheDocument()
  })

  it('показывает ошибку для неподдерживаемого формата', async () => {
    const onSceneParsed = vi.fn()
    const onImportError = vi.fn()
    render(<ImportPointCloudPanel onSceneParsed={onSceneParsed} onImportError={onImportError} />)

    const file = new File(['mock'], 'scene.txt', { type: 'text/plain' })
    const input = screen.getByLabelText('Выбрать файл облака точек')
    fireEvent.change(input, { target: { files: [file] } })

    expect(
      await screen.findByText('Поддерживаются только файлы .pcd, .ply, .las и .laz')
    ).toBeInTheDocument()
    expect(onSceneParsed).not.toHaveBeenCalled()
    expect(onImportError).toHaveBeenCalledTimes(1)
    expect(parsePointCloudFileMock).not.toHaveBeenCalled()
  })

  it('игнорирует результат устаревшего parse при более новом выборе файла', async () => {
    const onSceneParsed = vi.fn()
    let resolveSlow: (value: PointCloudScene) => void = () => undefined
    const slowScene: PointCloudScene = {
      format: 'pcd',
      points: [{ x: 1, y: 1, z: 1 }],
    }
    const fastScene: PointCloudScene = {
      format: 'ply',
      points: [{ x: 2, y: 2, z: 2 }],
    }

    parsePointCloudFileMock
      .mockImplementationOnce(
        () =>
          new Promise<PointCloudScene>((resolve) => {
            resolveSlow = resolve
          })
      )
      .mockResolvedValueOnce(fastScene)

    render(<ImportPointCloudPanel onSceneParsed={onSceneParsed} />)
    const input = screen.getByLabelText('Выбрать файл облака точек')

    const slowFile = new File(['slow'], 'slow.pcd', { type: 'application/octet-stream' })
    const fastFile = new File(['fast'], 'fast.ply', { type: 'application/octet-stream' })

    fireEvent.change(input, { target: { files: [slowFile] } })
    fireEvent.change(input, { target: { files: [fastFile] } })

    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledTimes(1)
    })
    expect(onSceneParsed).toHaveBeenCalledWith(fastScene, 'fast.ply')

    resolveSlow(slowScene)
    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledTimes(1)
    })
  })

  it('очищает сцену при ошибке парсинга', async () => {
    const onSceneParsed = vi.fn()
    const onImportError = vi.fn()
    parsePointCloudFileMock.mockRejectedValue(new Error('Не удалось распарсить содержимое файла'))

    render(<ImportPointCloudPanel onSceneParsed={onSceneParsed} onImportError={onImportError} />)

    const file = new File(['mock'], 'scene.pcd', { type: 'application/octet-stream' })
    const input = screen.getByLabelText('Выбрать файл облака точек')
    fireEvent.change(input, { target: { files: [file] } })

    expect(await screen.findByText('Не удалось распарсить содержимое файла')).toBeInTheDocument()
    expect(onSceneParsed).not.toHaveBeenCalled()
    expect(onImportError).toHaveBeenCalledTimes(1)
  })
})
