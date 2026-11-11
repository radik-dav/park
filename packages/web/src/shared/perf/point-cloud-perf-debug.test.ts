import { afterEach, describe, expect, it } from 'vitest'

import {
  publishParseMemoryDiagnostics,
  publishPointCloudViewerMetrics,
} from './point-cloud-perf-debug'

const parseMemory = {
  wasmBytesBeforeRead: 1,
  wasmBytesAfterRead: 2,
  wasmBytesAfterParse: 3,
  workerHeapBytesAfterRead: null,
  workerHeapBytesAfterParse: null,
}

describe('point-cloud perf debug', () => {
  afterEach(() => {
    publishParseMemoryDiagnostics(null)
    publishPointCloudViewerMetrics(null)
  })

  it('публикует parse и viewer метрики в одном snapshot', () => {
    publishParseMemoryDiagnostics(parseMemory)
    publishPointCloudViewerMetrics({
      renderedPointCount: 100,
      visibleChunkCount: 1,
      gpuChunkBytes: 2_400,
    })

    expect(window.__PCA_PERF__?.getSnapshot()).toEqual({
      parseMemory,
      viewer: { renderedPointCount: 100, visibleChunkCount: 1, gpuChunkBytes: 2_400 },
    })
  })

  it('возвращает копии и не позволяет изменить сохранённые значения через snapshot', () => {
    publishParseMemoryDiagnostics(parseMemory)
    const debug = window.__PCA_PERF__
    const firstSnapshot = debug?.getSnapshot()
    if (firstSnapshot?.parseMemory !== null && firstSnapshot?.parseMemory !== undefined) {
      firstSnapshot.parseMemory.wasmBytesBeforeRead = 999
    }

    expect(debug?.getSnapshot().parseMemory).toEqual(parseMemory)
    expect(Object.isFrozen(debug)).toBe(true)
  })
})
