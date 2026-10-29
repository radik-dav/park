import { describe, expect, it } from 'vitest'

import { recordHistory, redoHistory, undoHistory, type HistoryStacks } from './history'

const clone = (value: readonly number[]): readonly number[] => [...value]

describe('snapshot history', () => {
  it('записывает pre-state, ограничивает глубину и очищает redo', () => {
    let stacks: HistoryStacks<readonly number[], string> = { undo: [], redo: [] }
    stacks = recordHistory({
      stacks,
      snapshot: [0],
      meta: 'create',
      clone,
      now: 1,
      limit: 2,
    })
    stacks = recordHistory({
      stacks,
      snapshot: [0, 1],
      meta: 'edit',
      clone,
      now: 2,
      limit: 2,
    })
    stacks = recordHistory({
      stacks,
      snapshot: [0, 1, 2],
      meta: 'edit',
      clone,
      now: 3,
      limit: 2,
    })

    expect(stacks.undo.map((entry) => entry.snapshot)).toEqual([
      [0, 1],
      [0, 1, 2],
    ])
    expect(stacks.redo).toEqual([])
  })

  it('атомарно выполняет undo/redo и не мутирует snapshots', () => {
    const initial: HistoryStacks<readonly number[], string> = { undo: [], redo: [] }
    const recorded = recordHistory({
      stacks: initial,
      snapshot: [1],
      meta: 'create',
      clone,
      now: 1,
    })

    const undone = undoHistory(recorded, [1, 2], clone, 2)

    expect(undone?.snapshot).toEqual([1])
    expect(undone?.stacks.undo).toEqual([])
    expect(undone?.stacks.redo[0]?.snapshot).toEqual([1, 2])

    const redone = undone === null ? null : redoHistory(undone.stacks, undone.snapshot, clone, 3)

    expect(redone?.snapshot).toEqual([1, 2])
    expect(redone?.stacks.redo).toEqual([])
    expect(redone?.stacks.undo[0]?.snapshot).toEqual([1])
  })

  it('склеивает только разрешённые повторные изменения', () => {
    const initial: HistoryStacks<readonly number[], string> = { undo: [], redo: [] }
    const first = recordHistory({
      stacks: initial,
      snapshot: [1],
      meta: 'transform',
      clone,
      now: 100,
    })
    const coalesced = recordHistory({
      stacks: first,
      snapshot: [2],
      meta: 'transform',
      clone,
      now: 200,
      coalesce: (previous, next) => previous === 'transform' && next === 'transform',
    })

    expect(coalesced.undo).toHaveLength(1)
    expect(coalesced.undo[0]?.snapshot).toEqual([1])
  })
})
