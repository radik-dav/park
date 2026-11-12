import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ParseRequest, ParseWorkerResponse } from './worker-protocol'

interface PostedMessage {
  message: ParseWorkerResponse
  transfer: Transferable[] | undefined
}

interface FakeWorkerScope {
  onmessage: ((event: MessageEvent<ParseRequest>) => void) | null
  postMessage: (message: ParseWorkerResponse, transfer?: Transferable[]) => void
}

/** Подменяет self на фейковый worker-scope и возвращает его вместе с журналом postMessage. */
function installFakeScope(): { scope: FakeWorkerScope; posts: PostedMessage[] } {
  const posts: PostedMessage[] = []
  const scope: FakeWorkerScope = {
    onmessage: null,
    postMessage: (message, transfer) => {
      posts.push({ message, transfer })
    },
  }
  vi.stubGlobal('self', scope)
  return { scope, posts }
}

function dispatchParse(scope: FakeWorkerScope, file: File): void {
  scope.onmessage?.({ data: { type: 'parse', file } } as MessageEvent<ParseRequest>)
}

function createStreamingFile(name: string, chunks: readonly Uint8Array[]): File {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const reads = chunks.map((chunk) => ({ done: false, value: chunk }))
  const reader = {
    read: vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve(reads[0]))
      .mockImplementationOnce(() => Promise.resolve(reads[1]))
      .mockImplementation(() => Promise.resolve({ done: true, value: undefined })),
  }
  return {
    name,
    size: total,
    stream: () => ({ getReader: () => reader }),
  } as unknown as File
}

function createBufferedFile(name: string, bytes: Uint8Array): File {
  return {
    name,
    size: bytes.length,
    arrayBuffer: () => Promise.resolve(bytes.buffer),
  } as unknown as File
}

function postTypes(posts: readonly PostedMessage[]): string[] {
  return posts.map((post) => post.message.type)
}

async function waitForResult(posts: readonly PostedMessage[]): Promise<PostedMessage> {
  await vi.waitFor(() => {
    expect(postTypes(posts)).toContain('result')
  })
  const result = posts.find((post) => post.message.type === 'result')
  if (result === undefined) {
    throw new Error('result не был отправлен')
  }
  return result
}

describe('point-cloud-parser.worker', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('читает файл чанками с прогрессом reading и отдаёт результат с transfer', async () => {
    const { scope, posts } = installFakeScope()
    vi.stubGlobal('performance', { now: performance.now.bind(performance) })
    const positions = new Float32Array([9, 8, 7])
    const overviewPositions = new Float32Array(0)
    const lodNodes = [
      {
        center: [9, 8, 7] as [number, number, number],
        halfSize: 1,
        offset: 0,
        pointCount: 1,
        renderPointCount: 1,
        subtreePointCount: 1,
        children: [],
      },
    ]
    const memory = new WebAssembly.Memory({ initial: 1 })
    const initMock = vi.fn(() => Promise.resolve({ memory }))
    const parseMock = vi.fn(() => ({
      format: 'pcd' as const,
      positions,
      overviewPositions,
      lodNodes,
    }))
    vi.doMock('@pca/wasm', () => ({ default: initMock, parse_point_cloud: parseMock }))

    await import('./point-cloud-parser.worker')
    dispatchParse(
      scope,
      createStreamingFile('scene.pcd', [new Uint8Array([1, 2]), new Uint8Array([3])])
    )

    const result = await waitForResult(posts)

    expect(posts[0]?.message).toEqual({ type: 'progress', stage: 'reading', fraction: 0 })
    const readingFractions = posts.flatMap((post) =>
      post.message.type === 'progress' && post.message.stage === 'reading'
        ? [post.message.fraction]
        : []
    )
    // Промежуточные проценты троттлятся (≤1 сообщения/100 мс), финальный 1 — всегда.
    expect(readingFractions.at(-1)).toBe(1)
    for (const fraction of readingFractions) {
      expect(fraction).toBeGreaterThanOrEqual(0)
      expect(fraction).toBeLessThanOrEqual(1)
    }
    const messages = posts.map((post) => post.message)
    expect(messages).toContainEqual({ type: 'progress', stage: 'parsing' })
    // parsing идёт после reading и до result
    const parsingIndex = messages.findIndex(
      (message) => message.type === 'progress' && message.stage === 'parsing'
    )
    expect(parsingIndex).toBeGreaterThan(0)
    expect(parsingIndex).toBeLessThan(messages.length - 1)
    expect(postTypes(posts).at(-1)).toBe('result')
    expect(result.message).toEqual({
      type: 'result',
      format: 'pcd',
      positions,
      overviewPositions,
      lodNodes,
      memoryDiagnostics: {
        wasmBytesBeforeRead: 65_536,
        wasmBytesAfterRead: 65_536,
        wasmBytesAfterParse: 65_536,
        workerHeapBytesAfterRead: null,
        workerHeapBytesAfterParse: null,
      },
    })
    expect(result.transfer).toEqual([positions.buffer, overviewPositions.buffer])
    expect(result.transfer).toHaveLength(2)
    expect(parseMock).toHaveBeenCalledWith('scene.pcd', new Uint8Array([1, 2, 3]))
    expect(initMock).toHaveBeenCalledTimes(1)
  })

  it('троттлит промежуточный прогресс reading до одного сообщения за интервал', async () => {
    const { scope, posts } = installFakeScope()
    const positions = new Float32Array([1])
    const overviewPositions = new Float32Array(0)
    vi.doMock('@pca/wasm', () => ({
      default: vi.fn(() => Promise.resolve(undefined)),
      parse_point_cloud: vi.fn(() => ({ format: 'pcd' as const, positions, overviewPositions })),
    }))

    let now = 0
    const dateNowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now)
    const reads: { value: Uint8Array; at: number }[] = [
      { value: new Uint8Array([1, 2]), at: 50 },
      { value: new Uint8Array([3]), at: 200 },
      { value: new Uint8Array([4]), at: 250 },
    ]
    let readIndex = 0
    const reader = {
      read: vi.fn(() => {
        const next = reads[readIndex]
        readIndex += 1
        if (next === undefined) {
          return Promise.resolve({ done: true, value: undefined })
        }
        now = next.at
        return Promise.resolve({ done: false, value: next.value })
      }),
    }
    const file = {
      name: 'scene.pcd',
      size: 4,
      stream: () => ({ getReader: () => reader }),
    } as unknown as File

    try {
      await import('./point-cloud-parser.worker')
      dispatchParse(scope, file)
      await waitForResult(posts)
    } finally {
      dateNowSpy.mockRestore()
    }

    // Чтение началось в момент t=0: чанк на t=50 пропущен (<100 мс), на t=200
    // отправлен (0.75), на t=250 снова пропущен; финальный 1 — всегда.
    const readingFractions = posts.flatMap((post) =>
      post.message.type === 'progress' && post.message.stage === 'reading'
        ? [post.message.fraction]
        : []
    )
    expect(readingFractions).toEqual([0, 0.75, 1])
  })

  it('без File.stream читает через arrayBuffer (прогресс 0→1 скачком)', async () => {
    const { scope, posts } = installFakeScope()
    const positions = new Float32Array([1])
    const overviewPositions = new Float32Array(0)
    const parseMock = vi.fn(() => ({ format: 'pcd' as const, positions, overviewPositions }))
    vi.doMock('@pca/wasm', () => ({
      default: vi.fn(() => Promise.resolve(undefined)),
      parse_point_cloud: parseMock,
    }))

    await import('./point-cloud-parser.worker')
    dispatchParse(scope, createBufferedFile('scene.pcd', new Uint8Array([1, 2, 3])))

    await waitForResult(posts)

    const readingFractions = posts.flatMap((post) =>
      post.message.type === 'progress' && post.message.stage === 'reading'
        ? [post.message.fraction]
        : []
    )
    expect(readingFractions).toEqual([0, 1])
  })

  it('ошибку парсера маппит в error-сообщение', async () => {
    const { scope, posts } = installFakeScope()
    vi.doMock('@pca/wasm', () => ({
      default: vi.fn(() => Promise.resolve(undefined)),
      parse_point_cloud: vi.fn(() => {
        throw new Error('Не удалось распарсить содержимое файла')
      }),
    }))

    await import('./point-cloud-parser.worker')
    dispatchParse(scope, createBufferedFile('scene.pcd', new Uint8Array([1])))

    await vi.waitFor(() => {
      expect(postTypes(posts)).toContain('error')
    })
    expect(posts.at(-1)?.message).toEqual({
      type: 'error',
      message: 'Не удалось распарсить содержимое файла',
    })
  })

  it('не-Error исключение маппит в общее сообщение', async () => {
    const { scope, posts } = installFakeScope()
    vi.doMock('@pca/wasm', () => ({
      default: vi.fn(() => Promise.resolve(undefined)),
      parse_point_cloud: vi.fn(() => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw null
      }),
    }))

    await import('./point-cloud-parser.worker')
    dispatchParse(scope, createBufferedFile('scene.pcd', new Uint8Array([1])))

    await vi.waitFor(() => {
      expect(postTypes(posts)).toContain('error')
    })
    expect(posts.at(-1)?.message).toEqual({
      type: 'error',
      message: 'Ошибка парсинга файла облака точек',
    })
  })

  it('ошибка инициализации WASM маппит в сообщение об инициализации', async () => {
    const { scope, posts } = installFakeScope()
    vi.doMock('@pca/wasm', () => ({
      default: vi.fn(() => Promise.resolve(undefined)),
    }))

    await import('./point-cloud-parser.worker')
    dispatchParse(scope, createBufferedFile('scene.pcd', new Uint8Array([1])))

    await vi.waitFor(() => {
      expect(postTypes(posts)).toContain('error')
    })
    expect(posts.at(-1)?.message).toEqual({
      type: 'error',
      message: 'Не удалось инициализировать WASM-модуль парсера',
    })
  })
})
