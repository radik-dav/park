import { useRef, useState, type ChangeEvent, type DragEvent } from 'react'

import {
  decodeImageFile,
  validateImageFile,
  type PointCloudSceneData,
  type SceneData,
} from '@/entities/scene'
import { useToastStore } from '@/shared/ui/toast'
import {
  cancelPointCloudImport,
  isPointCloudImportCancelledError,
  parsePointCloudFile,
  type ImportProgress,
} from '@/shared/wasm/point-cloud-parser'

import {
  formatImportProgressMessage,
  validatePointCloudFile,
  type ImportStatus,
} from './import-state'

const IMAGE_FILE_PATTERN = /\.(?:jpe?g|png|webp)$/i

export interface UseSceneFileImportOptions {
  onSceneParsed: (scene: SceneData, fileName: string) => void | Promise<void>
  onImportError?: (() => void) | undefined
  getExpectedFileName?: (() => string | null) | undefined
  onUnexpectedFile?: ((expectedName: string, actualName: string) => void) | undefined
}

export interface SceneFileImport {
  status: ImportStatus
  message: string | null
  progress: ImportProgress | null
  isDragOver: boolean
  setFileInputNode: (node: HTMLInputElement | null) => void
  openFilePicker: () => void
  cancelImport: () => void
  handleInputChange: (event: ChangeEvent<HTMLInputElement>) => Promise<void>
  handleDrop: (event: DragEvent<HTMLElement>) => Promise<void>
  handleDragOver: (event: DragEvent<HTMLElement>) => void
  handleDragLeave: (event: DragEvent<HTMLElement>) => void
}

export function useSceneFileImport({
  onSceneParsed,
  onImportError,
  getExpectedFileName,
  onUnexpectedFile,
}: UseSceneFileImportOptions): SceneFileImport {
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
      useToastStore.getState().showToast('error', mismatchMessage)
      onUnexpectedFile?.(expectedFileName, file.name)
      return
    }

    const isImage = IMAGE_FILE_PATTERN.test(file.name)
    const validationError = isImage ? validateImageFile(file) : validatePointCloudFile(file)
    if (validationError !== null) {
      setStatus('error')
      setMessage(validationError)
      useToastStore.getState().showToast('error', validationError)
      onImportError?.()
      return
    }

    const requestId = ++importRequestIdRef.current
    setStatus('loading')
    setMessage(isImage ? 'Чтение изображения…' : 'Загрузка файла...')
    setProgress(null)

    try {
      let scene: SceneData
      if (isImage) {
        scene = await decodeImageFile(file)
      } else {
        const pointCloud = await parsePointCloudFile(file, {
          onProgress: (nextProgress) => {
            if (requestId !== importRequestIdRef.current) {
              return
            }
            setProgress(nextProgress)
            setMessage(formatImportProgressMessage(nextProgress))
          },
        })
        const pointCloudScene: PointCloudSceneData = { kind: 'point_cloud', ...pointCloud }
        scene = pointCloudScene
      }
      if (requestId !== importRequestIdRef.current) {
        if (scene.kind === 'image' && scene.image instanceof ImageBitmap) {
          scene.image.close()
        }
        return
      }
      await onSceneParsed(scene, file.name)
      if (requestId !== importRequestIdRef.current) {
        return
      }
      setStatus('success')
      setMessage('Файл успешно загружен')
      setProgress(null)
      useToastStore.getState().showToast('success', 'Файл успешно загружен')
    } catch (error: unknown) {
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
      const messageText = error instanceof Error ? error.message : 'Ошибка импорта сцены'
      setStatus('error')
      setMessage(messageText)
      setProgress(null)
      useToastStore.getState().showToast('error', messageText)
      onImportError?.()
    }
  }

  async function handleInputChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const selectedFile = event.target.files?.[0]
    if (selectedFile !== undefined) {
      await handleFile(selectedFile)
    }
  }

  async function handleDrop(event: DragEvent<HTMLElement>): Promise<void> {
    event.preventDefault()
    setIsDragOver(false)
    const droppedFile = event.dataTransfer.files[0]
    if (droppedFile !== undefined) {
      await handleFile(droppedFile)
    }
  }

  function handleDragOver(event: DragEvent<HTMLElement>): void {
    event.preventDefault()
    setIsDragOver(true)
  }

  function handleDragLeave(event: DragEvent<HTMLElement>): void {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragOver(false)
    }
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
