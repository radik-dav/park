export const PERF_SCHEMA_VERSION = 2

export interface RunMetrics {
  readonly importMs: number
  readonly heapBytes: number | null
  readonly firstFrameMs: number
  readonly fpsIdleAvg: number
  readonly fpsIdleP1: number
  readonly fpsOrbitAvg: number
  readonly fpsOrbitP1: number
  readonly fpsZoomAvg: number
  readonly fpsZoomP1: number
  readonly renderedPointCount: number
  readonly visibleChunkCount: number
  readonly gpuChunkBytes: number
  readonly wasmBytesBeforeRead: number | null
  readonly wasmBytesAfterRead: number | null
  readonly wasmBytesAfterParse: number | null
  readonly workerHeapBytesAfterRead: number | null
  readonly workerHeapBytesAfterParse: number | null
}

export interface SceneReport {
  readonly schemaVersion: typeof PERF_SCHEMA_VERSION
  readonly label: string
  readonly commit: string
  readonly file: string
  readonly points: number
  readonly runs: RunMetrics[]
  readonly median: RunMetrics | null
}

export interface ExpectedSceneReport {
  readonly label: string
  readonly commit: string
  readonly file: string
  readonly points: number
}

function readRecord(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${field}: ожидался объект`)
  }
  return value as Record<string, unknown>
}

function readNumber(record: Record<string, unknown>, field: string): number {
  const value = record[field]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${field}: ожидалось конечное число`)
  }
  return value
}

function readNullableNumber(record: Record<string, unknown>, field: string): number | null {
  const value = record[field]
  if (value === null) {
    return null
  }
  return readNumber(record, field)
}

function readExpectedString(
  record: Record<string, unknown>,
  field: string,
  expected: string
): void {
  if (record[field] !== expected) {
    throw new Error(`${field}: ожидалось ${expected}`)
  }
}

function parseRunMetrics(value: unknown, field: string): RunMetrics {
  const record = readRecord(value, field)
  return {
    importMs: readNumber(record, 'importMs'),
    heapBytes: readNullableNumber(record, 'heapBytes'),
    firstFrameMs: readNumber(record, 'firstFrameMs'),
    fpsIdleAvg: readNumber(record, 'fpsIdleAvg'),
    fpsIdleP1: readNumber(record, 'fpsIdleP1'),
    fpsOrbitAvg: readNumber(record, 'fpsOrbitAvg'),
    fpsOrbitP1: readNumber(record, 'fpsOrbitP1'),
    fpsZoomAvg: readNumber(record, 'fpsZoomAvg'),
    fpsZoomP1: readNumber(record, 'fpsZoomP1'),
    renderedPointCount: readNumber(record, 'renderedPointCount'),
    visibleChunkCount: readNumber(record, 'visibleChunkCount'),
    gpuChunkBytes: readNumber(record, 'gpuChunkBytes'),
    wasmBytesBeforeRead: readNullableNumber(record, 'wasmBytesBeforeRead'),
    wasmBytesAfterRead: readNullableNumber(record, 'wasmBytesAfterRead'),
    wasmBytesAfterParse: readNullableNumber(record, 'wasmBytesAfterParse'),
    workerHeapBytesAfterRead: readNullableNumber(record, 'workerHeapBytesAfterRead'),
    workerHeapBytesAfterParse: readNullableNumber(record, 'workerHeapBytesAfterParse'),
  }
}

export function parseSceneReport(value: unknown, expected: ExpectedSceneReport): SceneReport {
  const record = readRecord(value, 'report')
  if (record['schemaVersion'] !== PERF_SCHEMA_VERSION) {
    throw new Error(`schemaVersion: ожидалось ${String(PERF_SCHEMA_VERSION)}`)
  }
  readExpectedString(record, 'label', expected.label)
  readExpectedString(record, 'commit', expected.commit)
  readExpectedString(record, 'file', expected.file)
  const points = readNumber(record, 'points')
  if (points !== expected.points) {
    throw new Error(`points: ожидалось ${String(expected.points)}`)
  }
  const runsValue = record['runs']
  if (!Array.isArray(runsValue)) {
    throw new Error('runs: ожидался массив')
  }
  const runs = runsValue.map((run, index) => parseRunMetrics(run, `runs[${String(index)}]`))
  const medianValue = record['median']
  return {
    schemaVersion: PERF_SCHEMA_VERSION,
    label: expected.label,
    commit: expected.commit,
    file: expected.file,
    points: expected.points,
    runs,
    median: medianValue === null ? null : parseRunMetrics(medianValue, 'median'),
  }
}

export function medianOfNullable(values: readonly (number | null)[]): number | null {
  if (values.some((value) => value === null)) {
    return null
  }
  const numbers = values.filter((value): value is number => value !== null)
  if (numbers.length === 0) {
    return null
  }
  const sorted = [...numbers].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle]
  if (upper === undefined) {
    return null
  }
  if (sorted.length % 2 === 1) {
    return upper
  }
  const lower = sorted[middle - 1]
  return lower === undefined ? null : (lower + upper) / 2
}

function medianOfNumbers(values: readonly number[]): number {
  const median = medianOfNullable(values)
  if (median === null) {
    throw new Error('median: пустой набор числовых метрик')
  }
  return median
}

export function medianMetrics(runs: readonly RunMetrics[]): RunMetrics | null {
  if (runs.length === 0) {
    return null
  }
  return {
    importMs: medianOfNumbers(runs.map((run) => run.importMs)),
    heapBytes: medianOfNullable(runs.map((run) => run.heapBytes)),
    firstFrameMs: medianOfNumbers(runs.map((run) => run.firstFrameMs)),
    fpsIdleAvg: medianOfNumbers(runs.map((run) => run.fpsIdleAvg)),
    fpsIdleP1: medianOfNumbers(runs.map((run) => run.fpsIdleP1)),
    fpsOrbitAvg: medianOfNumbers(runs.map((run) => run.fpsOrbitAvg)),
    fpsOrbitP1: medianOfNumbers(runs.map((run) => run.fpsOrbitP1)),
    fpsZoomAvg: medianOfNumbers(runs.map((run) => run.fpsZoomAvg)),
    fpsZoomP1: medianOfNumbers(runs.map((run) => run.fpsZoomP1)),
    renderedPointCount: medianOfNumbers(runs.map((run) => run.renderedPointCount)),
    visibleChunkCount: medianOfNumbers(runs.map((run) => run.visibleChunkCount)),
    gpuChunkBytes: medianOfNumbers(runs.map((run) => run.gpuChunkBytes)),
    wasmBytesBeforeRead: medianOfNullable(runs.map((run) => run.wasmBytesBeforeRead)),
    wasmBytesAfterRead: medianOfNullable(runs.map((run) => run.wasmBytesAfterRead)),
    wasmBytesAfterParse: medianOfNullable(runs.map((run) => run.wasmBytesAfterParse)),
    workerHeapBytesAfterRead: medianOfNullable(runs.map((run) => run.workerHeapBytesAfterRead)),
    workerHeapBytesAfterParse: medianOfNullable(runs.map((run) => run.workerHeapBytesAfterParse)),
  }
}
