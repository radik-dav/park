import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { PointCloudScene } from '@/entities/point-cloud'

import { usePointCloudFileImport } from '../model/use-point-cloud-file-import'

const parsePointCloudFileMock = vi.fn<(file: File) => Promise<PointCloudScene>>()

vi.mock('@/shared/wasm/point-cloud-parser', () => ({
  parsePointCloudFile: (file: File) => parsePointCloudFileMock(file),
}))

interface HarnessProps {
  onSceneParsed: (scene: PointCloudScene, fileName: string) => void
  onImportError?: (() => void) | undefined
}

function Harness({ onSceneParsed, onImportError }: HarnessProps): ReactElement {
  const { status, message, setFileInputNode, handleInputChange } = usePointCloudFileImport({
    onSceneParsed,
    onImportError,
  })

  return (
    <div>
      <input
        aria-label="Выбрать файл облака точек"
        ref={setFileInputNode}
        type="file"
        onChange={(event) => void handleInputChange(event)}
      />
      {status !== 'idle' && message !== null ? <p>{message}</p> : null}
    </div>
  )
}

function selectFile(name: string): void {
  const file = new File(['mock'], name, { type: 'application/octet-stream' })
  fireEvent.change(screen.getByLabelText('Выбрать файл облака точек'), {
    target: { files: [file] },
  })
}

describe('usePointCloudFileImport', () => {
  beforeEach(() => {
    parsePointCloudFileMock.mockReset()
  })

  it('показывает loading и success при успешном парсинге', async () => {
    const onSceneParsed = vi.fn()
    parsePointCloudFileMock.mockResolvedValue({
      format: 'pcd',
      points: [{ x: 1, y: 2, z: 3 }],
    })

    render(<Harness onSceneParsed={onSceneParsed} />)
    selectFile('scene.pcd')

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
    render(<Harness onSceneParsed={onSceneParsed} onImportError={onImportError} />)

    selectFile('scene.txt')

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

    render(<Harness onSceneParsed={onSceneParsed} />)

    selectFile('slow.pcd')
    selectFile('fast.ply')

    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledTimes(1)
    })
    expect(onSceneParsed).toHaveBeenCalledWith(fastScene, 'fast.ply')

    resolveSlow(slowScene)
    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledTimes(1)
    })
  })

  it('показывает ошибку парсинга и вызывает onImportError', async () => {
    const onSceneParsed = vi.fn()
    const onImportError = vi.fn()
    parsePointCloudFileMock.mockRejectedValue(new Error('Не удалось распарсить содержимое файла'))

    render(<Harness onSceneParsed={onSceneParsed} onImportError={onImportError} />)
    selectFile('scene.pcd')

    expect(await screen.findByText('Не удалось распарсить содержимое файла')).toBeInTheDocument()
    expect(onSceneParsed).not.toHaveBeenCalled()
    expect(onImportError).toHaveBeenCalledTimes(1)
  })
})
