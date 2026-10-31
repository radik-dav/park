import type { CuboidAnnotation, EulerRadiansTuple, Vec3Tuple } from '@/entities/cuboid-annotation'
import { recordHistory, redoHistory, undoHistory, type HistoryEntry } from '@/shared/lib/history'
import { create } from 'zustand'

import { computeDuplicateOffset } from '../lib/compute-duplicate-offset'

export type TransformControlMode = 'translate' | 'rotate' | 'scale'

/** Глубина истории отмены (по мотивам общепринятых редакторов). */
const HISTORY_LIMIT = 50
/**
 * Окно склейки быстрых правок одного бокса: непрерывный drag манипулятора
 * и серия нажатий в поле класса не должны дробиться на десятки шагов undo.
 */
const COALESCE_WINDOW_MS = 800

type HistoryChangeKind = 'structural' | 'transform' | 'class'

interface CuboidHistoryMeta {
  kind: HistoryChangeKind
  cuboidId: string | null
}

type CuboidHistoryEntry = HistoryEntry<readonly CuboidAnnotation[], CuboidHistoryMeta>

interface CuboidAnnotationWidgetState {
  cuboids: readonly CuboidAnnotation[]
  selectedId: string | null
  transformMode: TransformControlMode
  undoStack: readonly CuboidHistoryEntry[]
  redoStack: readonly CuboidHistoryEntry[]
  addCuboid: (
    cuboid: Omit<CuboidAnnotation, 'id'> & Partial<Pick<CuboidAnnotation, 'id'>>
  ) => string
  removeCuboid: (id: string) => void
  duplicateCuboid: (id: string) => string | null
  selectCuboid: (id: string | null) => void
  setTransformMode: (mode: TransformControlMode) => void
  updateCuboidClass: (id: string, classId: string) => void
  updateCuboidTransform: (
    id: string,
    partial: Partial<Pick<CuboidAnnotation, 'position' | 'rotation' | 'scale'>>
  ) => void
  clearAll: () => void
  replaceCuboids: (cuboids: readonly CuboidAnnotation[]) => void
  undo: () => void
  redo: () => void
  clearHistory: () => void
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `cuboid-${Math.random().toString(36).slice(2, 11)}`
}

function cloneCuboids(cuboids: readonly CuboidAnnotation[]): CuboidAnnotation[] {
  return cuboids.map((cuboid) => ({
    id: cuboid.id,
    classId: cuboid.classId,
    position: [cuboid.position[0], cuboid.position[1], cuboid.position[2]],
    rotation: [cuboid.rotation[0], cuboid.rotation[1], cuboid.rotation[2]],
    scale: [cuboid.scale[0], cuboid.scale[1], cuboid.scale[2]],
  }))
}

function pushHistoryEntry(
  stack: readonly CuboidHistoryEntry[],
  previousCuboids: readonly CuboidAnnotation[],
  kind: HistoryChangeKind,
  cuboidId: string | null,
  lastEntry: CuboidHistoryEntry | undefined
): readonly CuboidHistoryEntry[] {
  const now = Date.now()
  return recordHistory({
    stacks: { undo: stack, redo: [] },
    snapshot: previousCuboids,
    meta: { kind, cuboidId },
    clone: cloneCuboids,
    now,
    limit: HISTORY_LIMIT,
    coalesce: (previous, next) =>
      lastEntry !== undefined &&
      previous.kind === next.kind &&
      previous.cuboidId === next.cuboidId &&
      next.kind !== 'structural' &&
      now - lastEntry.savedAt <= COALESCE_WINDOW_MS,
  }).undo
}

export const useCuboidAnnotationStore = create<CuboidAnnotationWidgetState>((set, get) => ({
  cuboids: [],
  selectedId: null,
  transformMode: 'translate',
  undoStack: [],
  redoStack: [],

  addCuboid: (input) => {
    const id = input.id ?? newId()
    const cuboid: CuboidAnnotation = {
      id,
      classId: input.classId,
      position: [input.position[0], input.position[1], input.position[2]],
      rotation: [input.rotation[0], input.rotation[1], input.rotation[2]],
      scale: [input.scale[0], input.scale[1], input.scale[2]],
    }
    set((state) => ({
      cuboids: [...state.cuboids, cuboid],
      selectedId: id,
      undoStack: pushHistoryEntry(
        state.undoStack,
        state.cuboids,
        'structural',
        id,
        state.undoStack[state.undoStack.length - 1]
      ),
      redoStack: [],
    }))
    return id
  },

  removeCuboid: (id) => {
    set((state) => ({
      cuboids: state.cuboids.filter((c) => c.id !== id),
      selectedId: state.selectedId === id ? null : state.selectedId,
      undoStack: pushHistoryEntry(
        state.undoStack,
        state.cuboids,
        'structural',
        id,
        state.undoStack[state.undoStack.length - 1]
      ),
      redoStack: [],
    }))
  },

  selectCuboid: (id) => {
    set({ selectedId: id })
  },

  duplicateCuboid: (id) => {
    const source = get().cuboids.find((c) => c.id === id)
    if (source === undefined) {
      return null
    }
    const [dx, dy, dz] = computeDuplicateOffset(source.rotation, source.scale[0])
    return get().addCuboid({
      classId: source.classId,
      position: [source.position[0] + dx, source.position[1] + dy, source.position[2] + dz],
      rotation: [source.rotation[0], source.rotation[1], source.rotation[2]],
      scale: [source.scale[0], source.scale[1], source.scale[2]],
    })
  },

  setTransformMode: (mode) => {
    set({ transformMode: mode })
  },

  updateCuboidClass: (id, classId) => {
    set((state) => ({
      cuboids: state.cuboids.map((c) => (c.id === id ? { ...c, classId } : c)),
      undoStack: pushHistoryEntry(
        state.undoStack,
        state.cuboids,
        'class',
        id,
        state.undoStack[state.undoStack.length - 1]
      ),
      redoStack: [],
    }))
  },

  updateCuboidTransform: (id, partial) => {
    set((state) => ({
      cuboids: state.cuboids.map((c) => {
        if (c.id !== id) {
          return c
        }
        return {
          ...c,
          position: partial.position ?? c.position,
          rotation: partial.rotation ?? c.rotation,
          scale: partial.scale ?? c.scale,
        }
      }),
      undoStack: pushHistoryEntry(
        state.undoStack,
        state.cuboids,
        'transform',
        id,
        state.undoStack[state.undoStack.length - 1]
      ),
      redoStack: [],
    }))
  },

  clearAll: () => {
    set({ cuboids: [], selectedId: null, undoStack: [], redoStack: [] })
  },

  replaceCuboids: (cuboids) => {
    set({
      cuboids: cuboids.map((cuboid) => ({
        id: cuboid.id,
        classId: cuboid.classId,
        position: [cuboid.position[0], cuboid.position[1], cuboid.position[2]],
        rotation: [cuboid.rotation[0], cuboid.rotation[1], cuboid.rotation[2]],
        scale: [cuboid.scale[0], cuboid.scale[1], cuboid.scale[2]],
      })),
      selectedId: null,
      // Смена сцены / восстановление аннотаций — новая сессия разметки, история не переносится.
      undoStack: [],
      redoStack: [],
    })
  },

  undo: () => {
    const { undoStack, redoStack, cuboids, selectedId } = get()
    const result = undoHistory({ undo: undoStack, redo: redoStack }, cuboids, cloneCuboids)
    if (result === null) {
      return
    }

    const restoredSelection =
      selectedId !== null && result.snapshot.some((c) => c.id === selectedId) ? selectedId : null

    set({
      cuboids: result.snapshot,
      selectedId: restoredSelection,
      undoStack: result.stacks.undo,
      redoStack: result.stacks.redo,
    })
  },

  redo: () => {
    const { undoStack, redoStack, cuboids, selectedId } = get()
    const result = redoHistory({ undo: undoStack, redo: redoStack }, cuboids, cloneCuboids)
    if (result === null) {
      return
    }

    const restoredSelection =
      selectedId !== null && result.snapshot.some((c) => c.id === selectedId) ? selectedId : null

    set({
      cuboids: result.snapshot,
      selectedId: restoredSelection,
      undoStack: result.stacks.undo,
      redoStack: result.stacks.redo,
    })
  },

  clearHistory: () => {
    set({ undoStack: [], redoStack: [] })
  },
}))

export function radiansToDegrees(rad: Vec3Tuple | EulerRadiansTuple): [number, number, number] {
  return [(rad[0] * 180) / Math.PI, (rad[1] * 180) / Math.PI, (rad[2] * 180) / Math.PI]
}

export function degreesToRadians(deg: readonly [number, number, number]): EulerRadiansTuple {
  return [(deg[0] * Math.PI) / 180, (deg[1] * Math.PI) / 180, (deg[2] * Math.PI) / 180]
}
