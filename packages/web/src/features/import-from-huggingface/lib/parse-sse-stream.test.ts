import { describe, expect, it } from 'vitest'

import { parseSseStream } from '../lib/parse-sse-stream'
import type { ImportEvent } from '../model/types'

function sseResponse(frames: string[], chunkSize = Number.POSITIVE_INFINITY): Response {
  const encoder = new TextEncoder()
  const text = frames.join('')
  const chunks: Uint8Array[] = []
  for (let offset = 0; offset < text.length; offset += chunkSize) {
    chunks.push(encoder.encode(text.slice(offset, offset + chunkSize)))
  }
  if (chunks.length === 0) {
    chunks.push(encoder.encode(''))
  }
  let index = 0
  const reader: ReadableStreamDefaultReader<Uint8Array> = {
    read: () =>
      Promise.resolve(
        index < chunks.length
          ? { done: false as const, value: chunks[index++] }
          : { done: true as const, value: undefined }
      ),
    releaseLock: () => undefined,
  } as ReadableStreamDefaultReader<Uint8Array>

  return {
    ok: true,
    body: { getReader: () => reader },
  } as unknown as Response
}

async function collect(response: Response): Promise<ImportEvent[]> {
  const events: ImportEvent[] = []
  for await (const event of parseSseStream(response)) {
    events.push(event)
  }
  return events
}

describe('parseSseStream', () => {
  it('парсит полные кадры', async () => {
    const response = sseResponse([
      'data: {"type":"file_started","filename":"a.pcd","size":10}\n\n',
      'data: {"type":"import_done","total":1}\n\n',
    ])

    const events = await collect(response)

    expect(events).toEqual([
      { type: 'file_started', filename: 'a.pcd', size: 10 },
      { type: 'import_done', total: 1 },
    ])
  })

  it('склеивает кадр, разорванный между чанками', async () => {
    const response = sseResponse(
      ['data: {"type":"file_progress","filename":"a.pcd","bytes":5}\n\n'],
      7
    )

    const events = await collect(response)

    expect(events).toEqual([{ type: 'file_progress', filename: 'a.pcd', bytes: 5 }])
  })

  it('пропускает keep-alive комментарии и пустые кадры', async () => {
    const response = sseResponse([
      ': keep-alive\n\n',
      '\n\n',
      'data: {"type":"import_done","total":0}\n\n',
      ': keep-alive\n\n',
    ])

    const events = await collect(response)

    expect(events).toEqual([{ type: 'import_done', total: 0 }])
  })

  it('парсит несколько событий в одном чанке и хвост без завершающего разделителя', async () => {
    const response = sseResponse([
      'data: {"type":"error","filename":"bad.txt","message":"Неподдерживаемый формат"}\n\ndata: {"type":"import_done","total":0}\n\n',
    ])

    const events = await collect(response)

    expect(events).toEqual([
      {
        type: 'error',
        filename: 'bad.txt',
        message: 'Неподдерживаемый формат',
      },
      { type: 'import_done', total: 0 },
    ])
  })

  it('бросает русскую ошибку на не-OK ответе', async () => {
    const response = { ok: false, body: null } as unknown as Response

    await expect(collect(response)).rejects.toThrow('Не удалось начать импорт')
  })
})
