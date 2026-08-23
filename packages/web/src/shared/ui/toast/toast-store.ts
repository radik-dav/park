import { create } from 'zustand'

export type ToastKind = 'error' | 'success' | 'info'

export interface ToastItem {
  id: number
  kind: ToastKind
  message: string
}

interface ToastState {
  toasts: ToastItem[]
  showToast: (kind: ToastKind, message: string) => void
  dismissToast: (id: number) => void
}

const AUTO_DISMISS_MS = 6000
const MAX_VISIBLE_TOASTS = 3

let nextToastId = 1
const autoDismissTimers = new Map<number, ReturnType<typeof setTimeout>>()

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],

  showToast: (kind, message) => {
    // Не дублируем активное уведомление с тем же текстом (защита от спама автосейва).
    if (useToastStore.getState().toasts.some((toast) => toast.message === message)) {
      return
    }

    const id = nextToastId
    nextToastId += 1
    set((state) => {
      const toasts = [...state.toasts, { id, kind, message }]
      return { toasts: toasts.slice(Math.max(toasts.length - MAX_VISIBLE_TOASTS, 0)) }
    })

    const timer = setTimeout(() => {
      useToastStore.getState().dismissToast(id)
    }, AUTO_DISMISS_MS)
    autoDismissTimers.set(id, timer)
  },

  dismissToast: (id) => {
    const timer = autoDismissTimers.get(id)
    if (timer !== undefined) {
      clearTimeout(timer)
      autoDismissTimers.delete(id)
    }
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }))
  },
}))
