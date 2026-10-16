import type { ImportEvent } from '../model/types'

/**
 * Парсит SSE-поток ответа в последовательность событий.
 * EventSource не подходит: backend ждёт POST с JSON-телом (ADR-013).
 * Кадры разделяются пустой строкой; строки-комментарии (`: keep-alive`)
 * пропускаются.
 */
export async function* parseSseStream(response: Response): AsyncGenerator<ImportEvent> {
  if (!response.ok) {
    throw new Error('Не удалось начать импорт')
  }
  const reader = response.body?.getReader()
  if (!reader) {
    throw new Error('Браузер не поддерживает потоковое чтение ответа')
  }

  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      buffer += decoder.decode(value, { stream: true })
      let separatorIndex = buffer.indexOf('\n\n')
      while (separatorIndex !== -1) {
        const frame = buffer.slice(0, separatorIndex)
        buffer = buffer.slice(separatorIndex + 2)
        const event = parseFrame(frame)
        if (event) {
          yield event
        }
        separatorIndex = buffer.indexOf('\n\n')
      }
    }
    const tail = parseFrame(buffer)
    if (tail) {
      yield tail
    }
  } finally {
    reader.releaseLock()
  }
}

function parseFrame(frame: string): ImportEvent | null {
  const data = frame
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => line.slice('data: '.length))
    .join('\n')
  if (data === '') {
    return null
  }
  return JSON.parse(data) as ImportEvent
}
