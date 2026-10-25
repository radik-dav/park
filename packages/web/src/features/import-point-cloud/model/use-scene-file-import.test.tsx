import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SceneData } from '@/entities/scene'

import { useSceneFileImport } from './use-scene-file-import'

function Harness({ onSceneParsed }: { onSceneParsed: (scene: SceneData) => void }): ReactElement {
  const { setFileInputNode, handleInputChange } = useSceneFileImport({ onSceneParsed })
  return (
    <input
      aria-label="Выбрать файл сцены"
      ref={setFileInputNode}
      type="file"
      onChange={(event) => void handleInputChange(event)}
    />
  )
}

describe('useSceneFileImport', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('импортирует изображение через общий файловый сценарий', async () => {
    const bitmap = { width: 32, height: 16, close: vi.fn() } as unknown as ImageBitmap
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap))
    const onSceneParsed = vi.fn()
    render(<Harness onSceneParsed={onSceneParsed} />)

    fireEvent.change(screen.getByLabelText('Выбрать файл сцены'), {
      target: { files: [new File(['image'], 'photo.png', { type: 'image/png' })] },
    })

    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledWith(
        { kind: 'image', image: bitmap, width: 32, height: 16 },
        'photo.png'
      )
    })
  })

  it('показывает успех только после завершения обработки сцены', async () => {
    const bitmap = { width: 32, height: 16, close: vi.fn() } as unknown as ImageBitmap
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap))
    let finishSceneHandling: (() => void) | undefined
    const sceneHandled = new Promise<void>((resolve) => {
      finishSceneHandling = resolve
    })
    function AsyncHarness(): ReactElement {
      const { message, setFileInputNode, handleInputChange } = useSceneFileImport({
        onSceneParsed: () => sceneHandled,
      })
      return (
        <>
          <input
            aria-label="Выбрать файл сцены"
            ref={setFileInputNode}
            type="file"
            onChange={(event) => void handleInputChange(event)}
          />
          {message}
        </>
      )
    }
    render(<AsyncHarness />)

    fireEvent.change(screen.getByLabelText('Выбрать файл сцены'), {
      target: { files: [new File(['image'], 'photo.png', { type: 'image/png' })] },
    })

    await screen.findByText('Чтение изображения…')
    expect(screen.queryByText('Файл успешно загружен')).not.toBeInTheDocument()
    finishSceneHandling?.()
    expect(await screen.findByText('Файл успешно загружен')).toBeInTheDocument()
  })

  it('не показывает поздний success после отмены во время сохранения', async () => {
    const bitmap = { width: 32, height: 16, close: vi.fn() } as unknown as ImageBitmap
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap))
    let finishSceneHandling: (() => void) | undefined
    const sceneHandled = new Promise<void>((resolve) => {
      finishSceneHandling = resolve
    })
    const onSceneParsed = vi.fn(() => sceneHandled)
    function CancelHarness(): ReactElement {
      const { message, setFileInputNode, handleInputChange, cancelImport } = useSceneFileImport({
        onSceneParsed,
      })
      return (
        <>
          <input
            aria-label="Выбрать файл сцены"
            ref={setFileInputNode}
            type="file"
            onChange={(event) => void handleInputChange(event)}
          />
          <button type="button" onClick={cancelImport}>
            Отменить импорт
          </button>
          {message}
        </>
      )
    }
    render(<CancelHarness />)
    fireEvent.change(screen.getByLabelText('Выбрать файл сцены'), {
      target: { files: [new File(['image'], 'photo.png', { type: 'image/png' })] },
    })
    await waitFor(() => {
      expect(onSceneParsed).toHaveBeenCalledOnce()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Отменить импорт' }))
    await act(async () => {
      finishSceneHandling?.()
      await sceneHandled
    })

    expect(screen.queryByText('Файл успешно загружен')).not.toBeInTheDocument()
  })

  it('проверяет строгое имя изображения при открытии из библиотеки', async () => {
    const onSceneParsed = vi.fn()
    const onUnexpectedFile = vi.fn()
    function ExpectedNameHarness(): ReactElement {
      const { message, setFileInputNode, handleInputChange } = useSceneFileImport({
        onSceneParsed,
        getExpectedFileName: () => 'expected.png',
        onUnexpectedFile,
      })
      return (
        <>
          <input
            aria-label="Выбрать файл сцены"
            ref={setFileInputNode}
            type="file"
            onChange={(event) => void handleInputChange(event)}
          />
          {message}
        </>
      )
    }
    render(<ExpectedNameHarness />)

    fireEvent.change(screen.getByLabelText('Выбрать файл сцены'), {
      target: { files: [new File(['image'], 'other.png', { type: 'image/png' })] },
    })

    expect(
      await screen.findByText('Выбранный файл other.png не соответствует сцене expected.png')
    ).toBeInTheDocument()
    expect(onUnexpectedFile).toHaveBeenCalledWith('expected.png', 'other.png')
    expect(onSceneParsed).not.toHaveBeenCalled()
  })
})
