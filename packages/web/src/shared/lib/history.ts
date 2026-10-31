export interface HistoryEntry<Snapshot, Meta> {
  readonly snapshot: Snapshot
  readonly meta: Meta
  readonly savedAt: number
}

export interface HistoryStacks<Snapshot, Meta> {
  readonly undo: readonly HistoryEntry<Snapshot, Meta>[]
  readonly redo: readonly HistoryEntry<Snapshot, Meta>[]
}

export interface HistoryResult<Snapshot, Meta> {
  readonly snapshot: Snapshot
  readonly stacks: HistoryStacks<Snapshot, Meta>
}

export interface RecordHistoryOptions<Snapshot, Meta> {
  readonly stacks: HistoryStacks<Snapshot, Meta>
  readonly snapshot: Snapshot
  readonly meta: Meta
  readonly clone: (value: Snapshot) => Snapshot
  readonly now?: number
  readonly limit?: number
  readonly coalesce?: (previous: Meta, next: Meta) => boolean
}

export function recordHistory<Snapshot, Meta>(
  options: RecordHistoryOptions<Snapshot, Meta>
): HistoryStacks<Snapshot, Meta> {
  const previous = options.stacks.undo.at(-1)
  if (previous !== undefined && options.coalesce?.(previous.meta, options.meta) === true) {
    return { undo: options.stacks.undo, redo: [] }
  }

  const entry: HistoryEntry<Snapshot, Meta> = {
    snapshot: options.clone(options.snapshot),
    meta: options.meta,
    savedAt: options.now ?? Date.now(),
  }
  const limit = options.limit ?? 50
  return {
    undo: [...options.stacks.undo, entry].slice(-limit),
    redo: [],
  }
}

export function undoHistory<Snapshot, Meta>(
  stacks: HistoryStacks<Snapshot, Meta>,
  current: Snapshot,
  clone: (value: Snapshot) => Snapshot,
  now = Date.now()
): HistoryResult<Snapshot, Meta> | null {
  const entry = stacks.undo.at(-1)
  if (entry === undefined) {
    return null
  }

  return {
    snapshot: clone(entry.snapshot),
    stacks: {
      undo: stacks.undo.slice(0, -1),
      redo: [...stacks.redo, { snapshot: clone(current), meta: entry.meta, savedAt: now }],
    },
  }
}

export function redoHistory<Snapshot, Meta>(
  stacks: HistoryStacks<Snapshot, Meta>,
  current: Snapshot,
  clone: (value: Snapshot) => Snapshot,
  now = Date.now()
): HistoryResult<Snapshot, Meta> | null {
  const entry = stacks.redo.at(-1)
  if (entry === undefined) {
    return null
  }

  return {
    snapshot: clone(entry.snapshot),
    stacks: {
      undo: [...stacks.undo, { snapshot: clone(current), meta: entry.meta, savedAt: now }],
      redo: stacks.redo.slice(0, -1),
    },
  }
}

export function clearHistory<Snapshot, Meta>(): HistoryStacks<Snapshot, Meta> {
  return { undo: [], redo: [] }
}
