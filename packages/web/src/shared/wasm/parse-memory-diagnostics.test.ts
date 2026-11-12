import { afterEach, describe, expect, it, vi } from 'vitest'

import { readWorkerHeapBytes } from './parse-memory-diagnostics'

describe('readWorkerHeapBytes', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('возвращает null без performance.memory, а не ложный ноль', () => {
    vi.stubGlobal('performance', {})

    expect(readWorkerHeapBytes()).toBeNull()
  })

  it('читает использованный heap при наличии API', () => {
    vi.stubGlobal('performance', { memory: { usedJSHeapSize: 12_345 } })

    expect(readWorkerHeapBytes()).toBe(12_345)
  })
})
