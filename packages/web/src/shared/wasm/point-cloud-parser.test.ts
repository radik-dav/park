import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PointCloudScene } from '@/entities/point-cloud'

import type { ParseWorkerResponse } from './worker-protocol'

const parsedScene: PointCloudScene = {
  format: 'pcd',
  positions: new Float32Array([1, 2, 3]),
  overviewPositions: new Float32Array(0),
}

function createFile(): File {
  return {
    name: 'scene.pcd',
    arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
  } as unknown as File
}

/** Фейковый Worker для прогона worker-ветки фасада в jsdom. */
class FakeWorker {
  static instances: FakeWorker[] = []
  static failNextPost = false

  onmessage: ((event: MessageEvent<ParseWorkerResponse>) => void) | null = null
  onerror: (() => void) | null = null
  terminated = false
  readonly messages: unknown[] = []

  constructor(
    readonly url: unknown,
    readonly options: unknown
  ) {
    FakeWorker.instances.push(this)
  }

  postMessage(message: unknown): void {
    if (FakeWorker.failNextPost) {
      FakeWorker.failNextPost = false
      throw new Error('DataCloneError: file could not be cloned')
    }
    this.messages.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  emit(message: ParseWorkerResponse): void {
    this.onmessage?.({ data: message } as MessageEvent<ParseWorkerResponse>)
  }

  emitError(): void {
    this.onerror?.()
  }
}

function lastWorker(): FakeWorker {
  const worker = FakeWorker.instances.at(-1)
  if (worker === undefined) {
    throw new Error('worker не был создан')
  }
  return worker
}

describe('parsePointCloudFile (fallback без Worker)', () => {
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

describe('parsePointCloudFile (worker-путь)', () => {
  beforeEach(() => {
    vi.resetModules()
    FakeWorker.instances = []
    vi.stubGlobal('Worker', FakeWorker)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('шлёт parse-запрос с файлом и резолвит сцену из result', async () => {
    const { parsePointCloudFile } = await import('./point-cloud-parser')
    const file = createFile()
    const promise = parsePointCloudFile(file)

    const worker = lastWorker()
    expect(worker.messages).toEqual([{ type: 'parse', file }])
    expect(worker.options).toEqual({ type: 'module' })

    worker.emit({
      type: 'result',
      format: 'pcd',
      positions: parsedScene.positions,
      overviewPositions: parsedScene.overviewPositions,
    })

    await expect(promise).resolves.toEqual(parsedScene)
    expect(worker.terminated).toBe(false)
  })

  it('пробрасывает этапный прогресс в onProgress', async () => {
    const { parsePointCloudFile } = await import('./point-cloud-parser')
    const progresses: unknown[] = []
    const promise = parsePointCloudFile(createFile(), {
      onProgress: (progress) => {
        progresses.push(progress)
      },
    })

    const worker = lastWorker()
    worker.emit({ type: 'progress', stage: 'reading', fraction: 0.42 })
    worker.emit({ type: 'progress', stage: 'parsing' })
    worker.emit({
      type: 'result',
      format: 'pcd',
      positions: parsedScene.positions,
      overviewPositions: parsedScene.overviewPositions,
    })

    await promise
    expect(progresses).toEqual([{ stage: 'reading', fraction: 0.42 }, { stage: 'parsing' }])
  })

  it('отклоняет промис на error и пересоздаёт worker на следующий импорт', async () => {
    const { parsePointCloudFile } = await import('./point-cloud-parser')

    const firstPromise = parsePointCloudFile(createFile())
    const firstWorker = lastWorker()
    firstWorker.emit({ type: 'error', message: 'битый файл' })

    await expect(firstPromise).rejects.toThrow('битый файл')
    expect(firstWorker.terminated).toBe(true)

    const secondPromise = parsePointCloudFile(createFile())
    const secondWorker = lastWorker()
    expect(secondWorker).not.toBe(firstWorker)
    secondWorker.emit({
      type: 'result',
      format: 'pcd',
      positions: parsedScene.positions,
      overviewPositions: parsedScene.overviewPositions,
    })
    await expect(secondPromise).resolves.toEqual(parsedScene)
  })

  it('cancelPointCloudImport отклоняет «Импорт отменён» и терминирует worker', async () => {
    const { cancelPointCloudImport, isPointCloudImportCancelledError, parsePointCloudFile } =
      await import('./point-cloud-parser')

    const promise = parsePointCloudFile(createFile())
    const worker = lastWorker()
    cancelPointCloudImport()

    await expect(promise).rejects.toThrow('Импорт отменён')
    await expect(promise).rejects.toSatisfy(isPointCloudImportCancelledError)
    expect(worker.terminated).toBe(true)
  })

  it('новый импорт автоматически отменяет незавершённый предыдущий', async () => {
    const { parsePointCloudFile } = await import('./point-cloud-parser')

    const firstPromise = parsePointCloudFile(createFile())
    const firstWorker = lastWorker()

    const secondPromise = parsePointCloudFile(createFile())
    const secondWorker = lastWorker()

    await expect(firstPromise).rejects.toThrow('Импорт отменён')
    expect(firstWorker.terminated).toBe(true)
    expect(secondWorker).not.toBe(firstWorker)

    secondWorker.emit({
      type: 'result',
      format: 'ply',
      positions: parsedScene.positions,
      overviewPositions: parsedScene.overviewPositions,
    })
    await expect(secondPromise).resolves.toEqual({ ...parsedScene, format: 'ply' })
  })

  it('переиспользует тёплый worker после успешного импорта', async () => {
    const { parsePointCloudFile } = await import('./point-cloud-parser')

    const firstPromise = parsePointCloudFile(createFile())
    const worker = lastWorker()
    worker.emit({
      type: 'result',
      format: 'pcd',
      positions: parsedScene.positions,
      overviewPositions: parsedScene.overviewPositions,
    })
    await firstPromise

    const secondPromise = parsePointCloudFile(createFile())
    expect(lastWorker()).toBe(worker)
    worker.emit({
      type: 'result',
      format: 'pcd',
      positions: parsedScene.positions,
      overviewPositions: parsedScene.overviewPositions,
    })
    await secondPromise
  })

  it('worker.onerror отклоняет промис общей ошибкой и терминирует worker', async () => {
    const { parsePointCloudFile } = await import('./point-cloud-parser')

    const promise = parsePointCloudFile(createFile())
    const worker = lastWorker()
    worker.emitError()

    await expect(promise).rejects.toThrow('Ошибка парсинга файла облака точек')
    expect(worker.terminated).toBe(true)
  })

  it('при синхронном throw из postMessage отклоняет промис и не оставляет pending', async () => {
    const { parsePointCloudFile } = await import('./point-cloud-parser')

    FakeWorker.failNextPost = true
    await expect(parsePointCloudFile(createFile())).rejects.toThrow(
      'DataCloneError: file could not be cloned'
    )
    expect(lastWorker().terminated).toBe(true)

    // Следующий импорт работает: pending не висит, worker пересоздан.
    const retryPromise = parsePointCloudFile(createFile())
    const retryWorker = lastWorker()
    expect(retryWorker.messages).toHaveLength(1)
    retryWorker.emit({
      type: 'result',
      format: 'pcd',
      positions: parsedScene.positions,
      overviewPositions: parsedScene.overviewPositions,
    })
    await expect(retryPromise).resolves.toEqual(parsedScene)
  })
})
