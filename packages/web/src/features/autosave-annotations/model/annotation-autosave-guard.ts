let restoreInProgress = false
let autosaveSuppressedDepth = 0

export function setAnnotationRestoreInProgress(active: boolean): void {
  restoreInProgress = active
}

export function runWithAnnotationAutosaveSuppressed(run: () => void): void {
  autosaveSuppressedDepth += 1
  try {
    run()
  } finally {
    autosaveSuppressedDepth -= 1
  }
}

export function isAnnotationAutosaveSuppressed(): boolean {
  return autosaveSuppressedDepth > 0 || restoreInProgress
}
