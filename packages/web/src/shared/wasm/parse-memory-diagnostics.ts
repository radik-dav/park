export function readWorkerHeapBytes(): number | null {
  const perf = performance as Performance & {
    memory?: { usedJSHeapSize?: number }
  }
  return typeof perf.memory?.usedJSHeapSize === 'number' ? perf.memory.usedJSHeapSize : null
}
