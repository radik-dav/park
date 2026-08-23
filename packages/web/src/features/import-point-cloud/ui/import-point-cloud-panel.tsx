import type { PointCloudScene } from '@/entities/point-cloud'
import { parsePointCloudFile } from '@/shared/wasm/point-cloud-parser'
import { useToastStore } from '@/shared/ui/toast'
import { useRef, useState, type ChangeEvent, type DragEvent, type ReactElement } from 'react'

import { validatePointCloudFile, type ImportStatus } from '../model/import-state'

function showErrorMessage(message: string): void {
  useToastStore.getState().showToast('error', message)
}

interface ImportPointCloudPanelProps {
  onSceneParsed: (scene: PointCloudScene, fileName: string) => void
  onImportError?: () => void
}

export function ImportPointCloudPanel({
  onSceneParsed,
  onImportError,
}: ImportPointCloudPanelProps): ReactElement {
  const [status, setStatus] = useState<ImportStatus>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const importRequestIdRef = useRef(0)

  async function handleFile(file: File): Promise<void> {
    const validationError = validatePointCloudFile(file)
    if (validationError !== null) {
      setStatus('error')
      setMessage(validationError)
      showErrorMessage(validationError)
      onImportError?.()
      return
    }

    const requestId = ++importRequestIdRef.current
    setStatus('loading')
    setMessage('Загрузка файла...')

    try {
      const scene = await parsePointCloudFile(file)
      if (requestId !== importRequestIdRef.current) {
        return
      }
      onSceneParsed(scene, file.name)
      setStatus('success')
      setMessage('Файл успешно загружен')
    } catch (error: unknown) {
      if (requestId !== importRequestIdRef.current) {
        return
      }
      const messageText =
        error instanceof Error ? error.message : 'Ошибка парсинга файла облака точек'
      setStatus('error')
      setMessage(messageText)
      showErrorMessage(messageText)
      onImportError?.()
    }
  }

  async function onInputChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const selectedFile = event.target.files?.[0]
    if (selectedFile === undefined) {
      return
    }

    await handleFile(selectedFile)
  }

  async function onDrop(event: DragEvent<HTMLDivElement>): Promise<void> {
    event.preventDefault()
    const droppedFile = event.dataTransfer.files[0]
    if (droppedFile === undefined) {
      return
    }

    await handleFile(droppedFile)
  }

  function openFilePicker(): void {
    inputRef.current?.click()
  }

  function onDragOver(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
  }

  return (
    <section className="space-y-3 rounded border border-slate-300 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
      <h2>Импорт облака точек</h2>
      <p>Перетащите файл или выберите его вручную.</p>
      <div
        onDrop={(event) => void onDrop(event)}
        onDragOver={onDragOver}
        className="rounded border border-dashed border-slate-400 p-6 text-center dark:border-slate-600"
      >
        <p className="mb-3">
          {`Поддерживаемые форматы: ASCII .pcd; .ply — ASCII и binary (little/big-endian), координаты вершин x, y, z; .las и сжатые .laz (LAS 1.0–1.4, laszip)`}
        </p>
        <label htmlFor="point-cloud-file-input" className="sr-only">
          Выбрать файл облака точек
        </label>
        <input
          id="point-cloud-file-input"
          ref={inputRef}
          type="file"
          accept=".pcd,.ply,.las,.laz"
          className="hidden"
          onChange={(event) => void onInputChange(event)}
        />
        <button
          type="button"
          onClick={openFilePicker}
          className="rounded border border-slate-300 bg-white px-4 py-2 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
        >
          Выбрать файл
        </button>
      </div>
      {status !== 'idle' && message !== null ? <p role="status">{message}</p> : null}
    </section>
  )
}
