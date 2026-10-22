import type { PointCloudScene } from '@/entities/point-cloud'
import {
  cancelPointCloudImport,
  isPointCloudImportCancelledError,
  parsePointCloudFile,
  type ImportProgress,
} from '@/shared/wasm/point-cloud-parser'
import { useToastStore } from '@/shared/ui/toast'
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react'

import {
  formatImportProgressMessage,
  validatePointCloudFile,
  type ImportStatus,
} from './import-state'

function showErrorMessage(message: string): void {
  useToastStore.getState().showToast('error', message)
}

function showSuccessMessage(message: string): void {
  useToastStore.getState().showToast('success', message)
}

export interface UsePointCloudFileImportOptions {
  onSceneParsed: (scene: PointCloudScene, fileName: string) => void
  onImportError?: (() => void) | undefined
  /** Если задано — выбранный файл обязан называться именно так (открытие сцены из библиотеки). */
  getExpectedFileName?: (() => string | null) | undefined
  /** Вызывается, когда имя выбранного файла не совпало с ожидаемым (импорт не выполняется). */
  onUnexpectedFile?: ((expectedName: string, actualName: string) => void) | undefined
}

export interface PointCloudFileImport {
  status: ImportStatus
  message: string | null
  /** Этапный прогресс импорта (issue #110); null вне фазы loading. */
  progress: ImportProgress | null
  isDragOver: boolean
  /** Callback-ref для скрытого <input type="file"> (react-hooks запрещает доступ к ref-объектам при рендере). */
  setFileInputNode: (node: HTMLInputElement | null) => void
  openFilePicker: () => void
  /** Отмена активного импорта: сброс в idle без error-тоста. */
  cancelImport: () => void
  handleInputChange: (event: ChangeEvent<HTMLInputElement>) => Promise<void>
  handleDrop: (event: DragEvent<HTMLElement>) => Promise<void>
  handleDragOver: (event: DragEvent<HTMLElement>) => void
  handleDragLeave: (event: DragEvent<HTMLElement>) => void
}

export function usePointCloudFileImport({
  onSceneParsed,
  onImportError,
  getExpectedFileName,
  onUnexpectedFile,
}: UsePointCloudFileImportOptions): PointCloudFileImport {
  const [status, setStatus] = useState<ImportStatus>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const inputNodeRef = useRef<HTMLInputElement | null>(null)
  const importRequestIdRef = useRef(0)

  function setFileInputNode(node: HTMLInputElement | null): void {
    inputNodeRef.current = node
  }

  function cancelImport(): void {
    // Гасим и колбэки внешнего парсера (requestId-guard), и сам worker.
    importRequestIdRef.current += 1
    cancelPointCloudImport()
    setStatus('idle')
    setMessage(null)
    setProgress(null)
  }

  async function handleFile(file: File): Promise<void> {
    const expectedFileName = getExpectedFileName?.() ?? null
    if (expectedFileName !== null && file.name !== expectedFileName) {
      const mismatchMessage = `Выбранный файл ${file.name} не соответствует сцене ${expectedFileName}`
      setStatus('error')
      setMessage(mismatchMessage)
      showErrorMessage(mismatchMessage)
      onUnexpectedFile?.(expectedFileName, file.name)
      return
    }

    const validationError = validatePointCloudFile(file)
    if (validationError !== null) {
      setStatus('error')
      setMessage(validationError)
      showErrorMessage(validationError)
      onImportError?.()
      return
    }

    // Новый файл автоматически отменяет предыдущий импорт: requestId-guard
    // гасит колбэки, фасад парсера терминирует незавершённый worker.
    const requestId = ++importRequestIdRef.current
    setStatus('loading')
    setMessage('Загрузка файла...')
    setProgress(null)

    try {
      const scene = await parsePointCloudFile(file, {
        onProgress: (nextProgress) => {
          if (requestId !== importRequestIdRef.current) {
            return
          }
          setProgress(nextProgress)
          setMessage(formatImportProgressMessage(nextProgress))
        },
      })
      if (requestId !== importRequestIdRef.current) {
        return
      }
      onSceneParsed(scene, file.name)
      setStatus('success')
      setMessage('Файл успешно загружен')
      setProgress(null)
      showSuccessMessage('Файл успешно загружен')
    } catch (error: unknown) {
      // Отмена (кнопкой или новым файлом) — не ошибка: без тоста. Если UI ещё
      // в loading (отмена пришла не через cancelImport) — сбрасываем в idle.
      if (isPointCloudImportCancelledError(error)) {
        if (requestId === importRequestIdRef.current) {
          setStatus('idle')
          setMessage(null)
          setProgress(null)
        }
        return
      }
      if (requestId !== importRequestIdRef.current) {
        return
      }
      const messageText =
        error instanceof Error ? error.message : 'Ошибка парсинга файла облака точек'
      setStatus('error')
      setMessage(messageText)
      setProgress(null)
      showErrorMessage(messageText)
      onImportError?.()
    }
  }

  async function handleInputChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const selectedFile = event.target.files?.[0]
    if (selectedFile === undefined) {
      return
    }
    await handleFile(selectedFile)
  }

  async function handleDrop(event: DragEvent<HTMLElement>): Promise<void> {
    event.preventDefault()
    setIsDragOver(false)
    const droppedFile = event.dataTransfer.files[0]
    if (droppedFile === undefined) {
      return
    }
    await handleFile(droppedFile)
  }

  function handleDragOver(event: DragEvent<HTMLElement>): void {
    event.preventDefault()
    setIsDragOver(true)
  }

  function handleDragLeave(event: DragEvent<HTMLElement>): void {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return
    }
    setIsDragOver(false)
  }

  function openFilePicker(): void {
    inputNodeRef.current?.click()
  }

  return {
    status,
    message,
    progress,
    isDragOver,
    setFileInputNode,
    openFilePicker,
    cancelImport,
    handleInputChange,
    handleDrop,
    handleDragOver,
    handleDragLeave,
  }
}
