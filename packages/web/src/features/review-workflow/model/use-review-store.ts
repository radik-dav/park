import { create } from 'zustand'

import type { SceneStatus } from '@/entities/scene'

import { fetchReviewEvents, setSceneStatus, type ReviewEvent } from '../api/review-api'

/** Сводка сцены из реестра, достаточная для привязки review-состояния. */
export interface ReviewSceneRef {
  readonly id: number
  readonly status: SceneStatus
}

interface ReviewWorkflowState {
  /** sceneKey открытой в редакторе сцены (null — сцена не открыта). */
  readonly sceneKey: string | null
  /** Числовой id в реестре (null — сцена ещё не сохранена или реестр не загружен). */
  readonly sceneId: number | null
  readonly status: SceneStatus
  /** История событий (null — ещё не загружалась). */
  readonly events: readonly ReviewEvent[] | null
  readonly isTransitioning: boolean
  readonly isHistoryLoading: boolean
  /**
   * Привязка открытой сцены: summary из реестра либо null
   * (новая локальная сцена — id появится после первого сохранения).
   */
  readonly bindScene: (sceneKey: string, summary: ReviewSceneRef | null) => void
  /** Обновление статуса из ответа автосохранения (поле sceneStatus). */
  readonly applySavedStatus: (status: SceneStatus) => void
  /** Сброс при закрытии/смене сцены. */
  readonly reset: () => void
  /** Переход статуса; ошибки API пробрасываются (ApiError с RU-текстом). */
  readonly transition: (to: SceneStatus, comment?: string) => Promise<void>
  /** Загрузка истории статусов. */
  readonly loadHistory: () => Promise<void>
}

export const useReviewStore = create<ReviewWorkflowState>((set, get) => ({
  sceneKey: null,
  sceneId: null,
  status: 'draft',
  events: null,
  isTransitioning: false,
  isHistoryLoading: false,

  bindScene: (sceneKey, summary) => {
    set({
      sceneKey,
      sceneId: summary?.id ?? null,
      status: summary?.status ?? 'draft',
      events: null,
    })
  },

  applySavedStatus: (status) => {
    set({ status })
  },

  reset: () => {
    set({ sceneKey: null, sceneId: null, status: 'draft', events: null })
  },

  transition: async (to, comment) => {
    const { sceneId } = get()
    if (sceneId === null) {
      throw new Error('Сцена ещё не сохранена: сначала дождитесь автосохранения')
    }
    set({ isTransitioning: true })
    try {
      const result = await setSceneStatus(sceneId, to, comment)
      // История устарела — сбрасываем, чтобы диалог перечитал её.
      set({ status: result.status, events: null })
    } finally {
      set({ isTransitioning: false })
    }
  },

  loadHistory: async () => {
    const { sceneId } = get()
    if (sceneId === null) {
      return
    }
    set({ isHistoryLoading: true })
    try {
      const events = await fetchReviewEvents(sceneId)
      set({ events })
    } finally {
      set({ isHistoryLoading: false })
    }
  },
}))
