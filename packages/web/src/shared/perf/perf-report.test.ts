import { describe, expect, it } from 'vitest'

import {
  medianMetrics,
  medianOfNullable,
  parseSceneReport,
  PERF_SCHEMA_VERSION,
  type RunMetrics,
} from './perf-report'

const expected = {
  label: 'before-lod',
  commit: 'abc123',
  file: 'scene-10m.ply',
  points: 10_000_000,
}

const run: RunMetrics = {
  importMs: 1,
  heapBytes: null,
  firstFrameMs: 2,
  fpsIdleAvg: 3,
  fpsIdleP1: 4,
  fpsOrbitAvg: 5,
  fpsOrbitP1: 6,
  fpsZoomAvg: 7,
  fpsZoomP1: 8,
  renderedPointCount: 9,
  visibleChunkCount: 1,
  gpuChunkBytes: 10,
  wasmBytesBeforeRead: 11,
  wasmBytesAfterRead: 12,
  wasmBytesAfterParse: 13,
  workerHeapBytesAfterRead: null,
  workerHeapBytesAfterParse: null,
}

describe('perf report v2', () => {
  it('не принимает latest, другой label/commit или неверную schema', () => {
    expect(() => parseSceneReport({}, expected)).toThrow('schemaVersion')
    const valid = {
      schemaVersion: PERF_SCHEMA_VERSION,
      ...expected,
      runs: [],
      median: null,
    }
    expect(parseSceneReport(valid, expected)).toEqual(valid)
    expect(() => parseSceneReport({ ...valid, label: 'latest' }, expected)).toThrow('label')
    expect(() => parseSceneReport({ ...valid, label: 'after-lod' }, expected)).toThrow('label')
    expect(() => parseSceneReport({ ...valid, commit: 'def456' }, expected)).toThrow('commit')
  })

  it('проверяет обязательный состав каждого run и nullable heap', () => {
    const valid = {
      schemaVersion: PERF_SCHEMA_VERSION,
      ...expected,
      runs: [run],
      median: run,
    }
    expect(parseSceneReport(valid, expected)).toEqual(valid)
    const runWithoutHeap = { ...run, heapBytes: undefined }
    expect(() => parseSceneReport({ ...valid, runs: [runWithoutHeap] }, expected)).toThrow(
      'heapBytes'
    )
  })

  it('медиана nullable не заменяет отсутствующие данные нулём', () => {
    expect(medianOfNullable([null, null])).toBeNull()
    expect(medianOfNullable([3, 1, 2])).toBe(2)
    expect(medianOfNullable([1, null, 3])).toBeNull()
    expect(medianOfNullable([1, 2, 3, 4])).toBe(2.5)
  })

  it('возвращает null для пустой медианы и медианы всех метрик', () => {
    expect(medianMetrics([])).toBeNull()
    expect(medianMetrics([run])?.fpsZoomAvg).toBe(7)
  })
})
