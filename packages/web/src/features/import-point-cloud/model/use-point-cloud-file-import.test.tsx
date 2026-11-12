import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { PointCloudScene } from '@/entities/point-cloud'
import type { ImportProgress } from '@/shared/wasm/point-cloud-parser'
import { useToastStore } from '@/shared/ui/toast'

import { usePointCloudFileImport } from '../model/use-point-cloud-file-import'

interface ParseOptions {
  onProgress?: ((progress: ImportProgress) => void) | undefined
}

class MockImportCancelledError extends Error {
  constructor() {
    super('Импорт отменён')
    this.name = 'PointCloudImportCancelledError'
  }
}

const parsePointCloudFileMock =
  vi.fn<(file: File, options?: ParseOptions) => Promise<PointCloudScene>>()
const cancelPointCloudImportMock = vi.fn<() => void>()

vi.mock('@/shared/wasm/point-cloud-parser', () => ({
  parsePointCloudFile: (file: File, options?: ParseOptions) =>
    parsePointCloudFileMock(file, options),
  cancelPointCloudImport: () => {
    cancelPointCloudImportMock()
  },
  isPointCloudImportCancelledError: (error: unknown) => error instanceof MockImportCancelledError,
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
  const { status, message, progress, setFileInputNode, cancelImport, handleInputChange } =
    usePointCloudFileImport({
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
      {progress !== null ? <output>{progress.stage}</output> : null}
      {status === 'loading' ? <button onClick={cancelImport}>Отмена</button> : null}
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
    cancelPointCloudImportMock.mockReset()
  })

  it('показывает loading и success при успешном парсинге', async () => {
    const onSceneParsed = vi.fn()
    const lodNodes: PointCloudScene['lodNodes'] = [
      {
        center: [1, 2, 3],
        halfSize: 4,
        offset: 0,
        pointCount: 1,
        renderPointCount: 1,
        subtreePointCount: 1,
        children: [],
      },
    ]
    parsePointCloudFileMock.mockResolvedValue({
      format: 'pcd',
      positions: new Float32Array([1, 2, 3]),
      overviewPositions: new Float32Array(0),
      lodNodes,
    })

    render(<Harness onSceneParsed={onSceneParsed} />)
    selectFile('scene.pcd')

    expect(screen.getByText('Загрузка файла...')).toBeInTheDocument()

    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledTimes(1)
    })
    expect(onSceneParsed).toHaveBeenCalledWith(
      {
        format: 'pcd',
        positions: new Float32Array([1, 2, 3]),
        overviewPositions: new Float32Array(0),
        lodNodes,
      },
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
      overviewPositions: new Float32Array(0),
    }
    const fastScene: PointCloudScene = {
      format: 'ply',
      positions: new Float32Array([2, 2, 2]),
      overviewPositions: new Float32Array(0),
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
      overviewPositions: new Float32Array(0),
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

  it('обновляет сообщение и этап по прогрессу чтения', async () => {
    const onSceneParsed = vi.fn()
    let resolveParse: (value: PointCloudScene) => void = () => undefined
    parsePointCloudFileMock.mockImplementation((_file, options) => {
      options?.onProgress?.({ stage: 'reading', fraction: 0.42 })
      return new Promise<PointCloudScene>((resolve) => {
        resolveParse = resolve
      })
    })

    render(<Harness onSceneParsed={onSceneParsed} />)
    selectFile('scene.pcd')

    expect(await screen.findByText('Чтение файла… 42%')).toBeInTheDocument()
    expect(screen.getByText('reading')).toBeInTheDocument()

    resolveParse({
      format: 'pcd',
      positions: new Float32Array([1, 2, 3]),
      overviewPositions: new Float32Array(0),
    })
    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledTimes(1)
    })
  })

  it('показывает этап обработки облака точек', async () => {
    const onSceneParsed = vi.fn()
    let resolveParse: (value: PointCloudScene) => void = () => undefined
    parsePointCloudFileMock.mockImplementation((_file, options) => {
      options?.onProgress?.({ stage: 'parsing' })
      return new Promise<PointCloudScene>((resolve) => {
        resolveParse = resolve
      })
    })

    render(<Harness onSceneParsed={onSceneParsed} />)
    selectFile('scene.pcd')

    expect(await screen.findByText('Обработка облака точек…')).toBeInTheDocument()
    expect(screen.getByText('parsing')).toBeInTheDocument()

    resolveParse({
      format: 'pcd',
      positions: new Float32Array([1, 2, 3]),
      overviewPositions: new Float32Array(0),
    })
    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledTimes(1)
    })
  })

  it('отмена сбрасывает статус в idle без тоста ошибки', async () => {
    const onSceneParsed = vi.fn()
    const onImportError = vi.fn()
    let rejectParse: (error: Error) => void = () => undefined
    parsePointCloudFileMock.mockImplementation(
      () =>
        new Promise<PointCloudScene>((_resolve, reject) => {
          rejectParse = reject
        })
    )
    cancelPointCloudImportMock.mockImplementation(() => {
      rejectParse(new MockImportCancelledError())
    })

    render(<Harness onSceneParsed={onSceneParsed} onImportError={onImportError} />)
    selectFile('scene.pcd')

    expect(await screen.findByText('Загрузка файла...')).toBeInTheDocument()
    const toastsBefore = useToastStore.getState().toasts.length

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))

    await waitFor(() => {
      expect(screen.queryByText('Загрузка файла...')).not.toBeInTheDocument()
    })
    expect(cancelPointCloudImportMock).toHaveBeenCalledTimes(1)
    expect(onSceneParsed).not.toHaveBeenCalled()
    expect(onImportError).not.toHaveBeenCalled()
    // Отмена — не ошибка: новых тостов (в т.ч. error) не появилось.
    expect(useToastStore.getState().toasts.length).toBe(toastsBefore)
  })

  it('ошибка отмены из парсера не показывает error-статус', async () => {
    const onSceneParsed = vi.fn()
    const onImportError = vi.fn()
    parsePointCloudFileMock.mockRejectedValue(new MockImportCancelledError())

    render(<Harness onSceneParsed={onSceneParsed} onImportError={onImportError} />)
    selectFile('scene.pcd')

    await waitFor(() => {
      expect(screen.queryByText('Загрузка файла...')).not.toBeInTheDocument()
    })
    expect(onSceneParsed).not.toHaveBeenCalled()
    expect(onImportError).not.toHaveBeenCalled()
  })
})
