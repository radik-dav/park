import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { PointCloudScene } from '@/entities/point-cloud'
import { useToastStore } from '@/shared/ui/toast'

import { usePointCloudFileImport } from '../model/use-point-cloud-file-import'

const parsePointCloudFileMock = vi.fn<(file: File) => Promise<PointCloudScene>>()

vi.mock('@/shared/wasm/point-cloud-parser', () => ({
  parsePointCloudFile: (file: File) => parsePointCloudFileMock(file),
}))

interface HarnessProps {
  onSceneParsed: (scene: PointCloudScene, fileName: string) => void
  onImportError?: (() => void) | undefined
  getExpectedFileName?: (() => string | null) | undefined
  onUnexpectedFile?: ((expectedName: string, actualName: string) => void) | undefined
}

function Harness({
  onSceneParsed,
  onImportError,
  getExpectedFileName,
  onUnexpectedFile,
}: HarnessProps): ReactElement {
  const { status, message, setFileInputNode, handleInputChange } = usePointCloudFileImport({
    onSceneParsed,
    onImportError,
    getExpectedFileName,
    onUnexpectedFile,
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
      positions: new Float32Array([1, 2, 3]),
    })

    render(<Harness onSceneParsed={onSceneParsed} />)
    selectFile('scene.pcd')

    expect(screen.getByText('Загрузка файла...')).toBeInTheDocument()

    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledTimes(1)
    })
    expect(onSceneParsed).toHaveBeenCalledWith(
      { format: 'pcd', positions: new Float32Array([1, 2, 3]) },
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
      positions: new Float32Array([1, 1, 1]),
    }
    const fastScene: PointCloudScene = {
      format: 'ply',
      positions: new Float32Array([2, 2, 2]),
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

  it('блокирует файл с неожиданным именем и вызывает onUnexpectedFile', async () => {
    const onSceneParsed = vi.fn()
    const onImportError = vi.fn()
    const onUnexpectedFile = vi.fn()

    render(
      <Harness
        onSceneParsed={onSceneParsed}
        onImportError={onImportError}
        getExpectedFileName={() => 'demo.pcd'}
        onUnexpectedFile={onUnexpectedFile}
      />
    )
    selectFile('other.pcd')

    expect(
      await screen.findByText('Выбранный файл other.pcd не соответствует сцене demo.pcd')
    ).toBeInTheDocument()
    expect(onSceneParsed).not.toHaveBeenCalled()
    expect(onImportError).not.toHaveBeenCalled()
    expect(parsePointCloudFileMock).not.toHaveBeenCalled()
    expect(onUnexpectedFile).toHaveBeenCalledTimes(1)
    expect(onUnexpectedFile).toHaveBeenCalledWith('demo.pcd', 'other.pcd')
    expect(
      useToastStore
        .getState()
        .toasts.some(
          (toast) => toast.message === 'Выбранный файл other.pcd не соответствует сцене demo.pcd'
        )
    ).toBe(true)
  })

  it('пропускает файл с ожидаемым именем', async () => {
    const onSceneParsed = vi.fn()
    const onUnexpectedFile = vi.fn()
    parsePointCloudFileMock.mockResolvedValue({
      format: 'pcd',
      positions: new Float32Array([1, 2, 3]),
    })

    render(
      <Harness
        onSceneParsed={onSceneParsed}
        getExpectedFileName={() => 'demo.pcd'}
        onUnexpectedFile={onUnexpectedFile}
      />
    )
    selectFile('demo.pcd')

    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledTimes(1)
    })
    expect(onUnexpectedFile).not.toHaveBeenCalled()
  })
})
