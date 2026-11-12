import type { ParseMemoryDiagnostics } from '../wasm/worker-protocol'

export interface PointCloudViewerPerfMetrics {
  renderedPointCount: number
  visibleChunkCount: number
  gpuChunkBytes: number
}

export interface PointCloudPerfSnapshot {
  parseMemory: ParseMemoryDiagnostics | null
  viewer: PointCloudViewerPerfMetrics | null
}

export interface PointCloudPerfDebug {
  getSnapshot: () => PointCloudPerfSnapshot
}

declare global {
  interface Window {
    __PCA_PERF__?: PointCloudPerfDebug
  }
}

let parseMemory: ParseMemoryDiagnostics | null = null
let viewer: PointCloudViewerPerfMetrics | null = null

export function publishParseMemoryDiagnostics(value: ParseMemoryDiagnostics | null): void {
  if (import.meta.env.DEV) {
    parseMemory = value
  }
}

export function publishPointCloudViewerMetrics(value: PointCloudViewerPerfMetrics | null): void {
  if (import.meta.env.DEV) {
    viewer = value
  }
}

if (import.meta.env.DEV) {
  const debug: PointCloudPerfDebug = Object.freeze({
    getSnapshot: () => ({
      parseMemory: parseMemory === null ? null : { ...parseMemory },
      viewer: viewer === null ? null : { ...viewer },
    }),
  })
  Object.defineProperty(window, '__PCA_PERF__', {
    value: debug,
    configurable: true,
  })
}
