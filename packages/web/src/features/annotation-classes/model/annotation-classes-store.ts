import { create } from 'zustand'

import type { ClassDefinition } from '@/entities/annotation-class'
import { useToastStore } from '@/shared/ui/toast'

import {
  createClassRequest,
  deleteClassRequest,
  fetchClasses,
  updateClassRequest,
} from '../api/classes-api'
import { pickFreeColor } from '../lib/palette'
import { slugifyLabel } from '../lib/slugify'

export type AnnotationClassesStatus = 'idle' | 'loading' | 'ready' | 'error'

interface AnnotationClassesState {
  classes: ClassDefinition[]
  status: AnnotationClassesStatus
  refresh: () => Promise<void>
  /** Создаёт класс; при ошибке — тост и `null`. */
  createClass: (input: {
    label: string
    color?: string
    id?: string
  }) => Promise<ClassDefinition | null>
  updateClass: (id: string, input: { label: string; color: string }) => Promise<void>
  deleteClass: (id: string) => Promise<void>
  /**
   * Класс для свободного label (старые документы v1): находит по label
   * или авто-регистрирует (slug + свободный цвет). Возвращает classId.
   */
  ensureClassForLabel: (label: string) => Promise<string | null>
  /**
   * Регистрирует класс из документного `classDefinitions`, если его нет
   * глобально (цвет — из документа, без цвета — из палитры).
   */
  ensureClassFromDefinition: (definition: {
    id: string
    label: string
    color?: string
  }) => Promise<void>
}

function sortByLabel(classes: readonly ClassDefinition[]): ClassDefinition[] {
  return [...classes].sort((a, b) => a.label.localeCompare(b.label, 'ru'))
}

function showError(message: string): void {
  useToastStore.getState().showToast('error', message)
}

export const useAnnotationClassesStore = create<AnnotationClassesState>((set, get) => ({
  classes: [],
  status: 'idle',

  refresh: async () => {
    set({ status: 'loading' })
    try {
      const classes = await fetchClasses()
      set({ classes: sortByLabel(classes), status: 'ready' })
    } catch {
      set({ classes: [], status: 'error' })
    }
  },

  createClass: async (input) => {
    const color =
      input.color ??
      pickFreeColor(
        get().classes.map((item) => item.color),
        input.label
      )
    try {
      const created = await createClassRequest({ ...input, color })
      set((state) => ({ classes: sortByLabel([...state.classes, created]) }))
      return created
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Не удалось создать класс')
      return null
    }
  },

  updateClass: async (id, input) => {
    const previous = get().classes
    set((state) => ({
      classes: sortByLabel(
        state.classes.map((item) => (item.id === id ? { ...item, ...input } : item))
      ),
    }))
    try {
      await updateClassRequest(id, input)
    } catch (error) {
      set({ classes: previous })
      showError(error instanceof Error ? error.message : 'Не удалось обновить класс')
    }
  },

  deleteClass: async (id) => {
    const previous = get().classes
    set((state) => ({ classes: state.classes.filter((item) => item.id !== id) }))
    try {
      await deleteClassRequest(id)
    } catch (error) {
      set({ classes: previous })
      showError(error instanceof Error ? error.message : 'Не удалось удалить класс')
    }
  },

  ensureClassForLabel: async (label) => {
    const existing = get().classes.find((item) => item.label === label)
    if (existing !== undefined) {
      return existing.id
    }
    const slug = slugifyLabel(label)
    const idTaken = slug !== null && get().classes.some((item) => item.id === slug)
    const input = slug !== null && !idTaken ? { label, id: slug } : { label }
    const created = await get().createClass(input)
    return created?.id ?? null
  },

  ensureClassFromDefinition: async (definition) => {
    if (get().classes.some((item) => item.id === definition.id)) {
      return
    }
    await get().createClass(
      definition.color === undefined
        ? { id: definition.id, label: definition.label }
        : { id: definition.id, label: definition.label, color: definition.color }
    )
  },
}))

export function findClassById(
  classes: readonly ClassDefinition[],
  id: string
): ClassDefinition | undefined {
  return classes.find((item) => item.id === id)
}
