import type { AnnotationPoint2D } from '@/entities/annotation'
import type {
  ImageAnnotation,
  ImageAnnotationShape,
  ImageAnnotationSnapshot,
  ImageAnnotationTool,
} from '@/entities/annotation/model/image-annotation'
import { recordHistory, redoHistory, undoHistory, type HistoryEntry } from '@/shared/lib/history'
import { create } from 'zustand'

import {
  clampPoint,
  normalizeRect,
  removeDuplicateTail,
  type ImageBounds,
} from '../lib/image-geometry'

export type ImageDraft =
  | {
      readonly type: 'rect'
      readonly start: AnnotationPoint2D
      readonly current: AnnotationPoint2D
    }
  | {
      readonly type: 'polygon' | 'polyline'
      readonly points: readonly AnnotationPoint2D[]
    }

type HistoryMeta = 'structural' | 'geometry' | 'class' | 'tags'
type ImageHistoryEntry = HistoryEntry<ImageAnnotationSnapshot, HistoryMeta>

interface ImageAnnotationState extends ImageAnnotationSnapshot {
  readonly selectedId: string | null
  readonly activeClassId: string | null
  readonly tool: ImageAnnotationTool
  readonly draft: ImageDraft | null
  readonly revision: number
  readonly undoStack: readonly ImageHistoryEntry[]
  readonly redoStack: readonly ImageHistoryEntry[]
  readonly setTool: (tool: ImageAnnotationTool) => void
  readonly setActiveClassId: (id: string | null) => void
  readonly addObject: (input: {
    readonly classId: string
    readonly shape: ImageAnnotationShape
    readonly id?: string
  }) => string
  readonly removeObject: (id: string) => void
  readonly updateObjectClass: (id: string, classId: string) => void
  readonly commitShape: (id: string, shape: ImageAnnotationShape) => void
  readonly toggleTag: (id: string) => void
  readonly selectObject: (id: string | null) => void
  readonly setDraft: (draft: ImageDraft | null) => void
  readonly cancelDraft: () => void
  readonly completeDraft: (bounds: ImageBounds) => string | null
  readonly undo: () => void
  readonly redo: () => void
  readonly replaceAll: (snapshot: ImageAnnotationSnapshot) => void
  readonly clearAll: () => void
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `image-${Math.random().toString(36).slice(2, 11)}`
}

function cloneShape(shape: ImageAnnotationShape): ImageAnnotationShape {
  if (shape.type === 'rect') {
    return { ...shape, rect: { ...shape.rect } }
  }
  if (shape.type === 'point') {
    return { ...shape, point: { ...shape.point } }
  }
  if (shape.type === 'polygon') {
    return {
      ...shape,
      polygon: { points: shape.polygon.points.map((point) => ({ ...point })) },
    }
  }
  return {
    ...shape,
    polyline: { points: shape.polyline.points.map((point) => ({ ...point })) },
  }
}

function cloneSnapshot(snapshot: ImageAnnotationSnapshot): ImageAnnotationSnapshot {
  return {
    objects: snapshot.objects.map((object) => ({
      ...object,
      shape: cloneShape(object.shape),
    })),
    tags: [...snapshot.tags],
  }
}

interface HistoryState extends ImageAnnotationSnapshot {
  readonly revision: number
  readonly undoStack: readonly ImageHistoryEntry[]
  readonly redoStack: readonly ImageHistoryEntry[]
}

function commitSnapshot(
  state: HistoryState,
  next: ImageAnnotationSnapshot,
  meta: HistoryMeta
): Pick<ImageAnnotationState, 'objects' | 'tags' | 'undoStack' | 'redoStack' | 'revision'> {
  const stacks = recordHistory({
    stacks: { undo: state.undoStack, redo: state.redoStack },
    snapshot: { objects: state.objects, tags: state.tags },
    meta,
    clone: cloneSnapshot,
    limit: 50,
  })
  return {
    objects: next.objects,
    tags: next.tags,
    undoStack: stacks.undo,
    redoStack: stacks.redo,
    revision: state.revision + 1,
  }
}

export const useImageAnnotationStore = create<ImageAnnotationState>((set, get) => ({
  objects: [],
  tags: [],
  selectedId: null,
  activeClassId: null,
  tool: 'select',
  draft: null,
  revision: 0,
  undoStack: [],
  redoStack: [],

  setTool: (tool) => {
    set((state) => ({ tool, draft: null, revision: state.revision + 1 }))
  },

  setActiveClassId: (activeClassId) => {
    set({ activeClassId })
  },

  addObject: (input) => {
    const id = input.id ?? newId()
    const object: ImageAnnotation = {
      id,
      classId: input.classId,
      shape: cloneShape(input.shape),
    }
    set((state) => ({
      ...commitSnapshot(
        state,
        { objects: [...state.objects, object], tags: state.tags },
        'structural'
      ),
      selectedId: id,
      draft: null,
    }))
    return id
  },

  removeObject: (id) => {
    const state = get()
    if (!state.objects.some((object) => object.id === id)) {
      return
    }
    set({
      ...commitSnapshot(
        state,
        {
          objects: state.objects.filter((object) => object.id !== id),
          tags: state.tags,
        },
        'structural'
      ),
      selectedId: state.selectedId === id ? null : state.selectedId,
      draft: null,
    })
  },

  updateObjectClass: (id, classId) => {
    const state = get()
    const object = state.objects.find((candidate) => candidate.id === id)
    if (object === undefined || object.classId === classId) {
      return
    }
    set({
      ...commitSnapshot(
        state,
        {
          objects: state.objects.map((candidate) =>
            candidate.id === id ? { ...candidate, classId } : candidate
          ),
          tags: state.tags,
        },
        'class'
      ),
      draft: null,
    })
  },

  commitShape: (id, shape) => {
    const state = get()
    const object = state.objects.find((candidate) => candidate.id === id)
    if (object === undefined || JSON.stringify(object.shape) === JSON.stringify(shape)) {
      return
    }
    set({
      ...commitSnapshot(
        state,
        {
          objects: state.objects.map((candidate) =>
            candidate.id === id ? { ...candidate, shape: cloneShape(shape) } : candidate
          ),
          tags: state.tags,
        },
        'geometry'
      ),
      draft: null,
    })
  },

  toggleTag: (id) => {
    const state = get()
    const tags = state.tags.includes(id)
      ? state.tags.filter((tag) => tag !== id)
      : [...state.tags, id]
    set(commitSnapshot(state, { objects: state.objects, tags }, 'tags'))
  },

  selectObject: (selectedId) => {
    set((state) => ({ selectedId, revision: state.revision + 1 }))
  },

  setDraft: (draft) => {
    set((state) => ({ draft, revision: state.revision + 1 }))
  },

  cancelDraft: () => {
    set((state) => ({ draft: null, revision: state.revision + 1 }))
  },

  completeDraft: (bounds) => {
    const state = get()
    const draft = state.draft
    if (draft === null || state.activeClassId === null) {
      return null
    }

    let shape: ImageAnnotationShape
    if (draft.type === 'rect') {
      const rect = normalizeRect(draft.start, draft.current, bounds)
      if (rect === null) {
        set((current) => ({ draft: null, revision: current.revision + 1 }))
        return null
      }
      shape = { type: 'rect', rect }
    } else {
      const points = removeDuplicateTail(draft.points).map((point) => clampPoint(point, bounds))
      const minimum = draft.type === 'polygon' ? 3 : 2
      if (points.length < minimum) {
        return null
      }
      shape =
        draft.type === 'polygon'
          ? { type: 'polygon', polygon: { points } }
          : { type: 'polyline', polyline: { points } }
    }

    return get().addObject({ classId: state.activeClassId, shape })
  },

  undo: () => {
    const state = get()
    const result = undoHistory(
      { undo: state.undoStack, redo: state.redoStack },
      { objects: state.objects, tags: state.tags },
      cloneSnapshot
    )
    if (result === null) {
      return
    }
    const selectedId =
      state.selectedId !== null &&
      result.snapshot.objects.some((object) => object.id === state.selectedId)
        ? state.selectedId
        : null
    set({
      objects: result.snapshot.objects,
      tags: result.snapshot.tags,
      selectedId,
      draft: null,
      undoStack: result.stacks.undo,
      redoStack: result.stacks.redo,
      revision: state.revision + 1,
    })
  },

  redo: () => {
    const state = get()
    const result = redoHistory(
      { undo: state.undoStack, redo: state.redoStack },
      { objects: state.objects, tags: state.tags },
      cloneSnapshot
    )
    if (result === null) {
      return
    }
    const selectedId =
      state.selectedId !== null &&
      result.snapshot.objects.some((object) => object.id === state.selectedId)
        ? state.selectedId
        : null
    set({
      objects: result.snapshot.objects,
      tags: result.snapshot.tags,
      selectedId,
      draft: null,
      undoStack: result.stacks.undo,
      redoStack: result.stacks.redo,
      revision: state.revision + 1,
    })
  },

  replaceAll: (snapshot) => {
    const restored = cloneSnapshot(snapshot)
    set((state) => ({
      objects: restored.objects,
      tags: [...new Set(restored.tags)],
      selectedId: null,
      tool: 'select',
      draft: null,
      undoStack: [],
      redoStack: [],
      revision: state.revision + 1,
    }))
  },

  clearAll: () => {
    set((state) => ({
      objects: [],
      tags: [],
      selectedId: null,
      activeClassId: null,
      tool: 'select',
      draft: null,
      undoStack: [],
      redoStack: [],
      revision: state.revision + 1,
    }))
  },
}))
