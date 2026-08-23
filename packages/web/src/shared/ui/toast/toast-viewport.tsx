import type { ReactElement } from 'react'

import { useToastStore, type ToastKind } from './toast-store'

const KIND_STYLES = {
  error:
    'border-red-400 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100',
  success:
    'border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100',
  info: 'border-slate-400 bg-white text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100',
} as const satisfies Record<ToastKind, string>

export function ToastViewport(): ReactElement {
  const toasts = useToastStore((state) => state.toasts)
  const dismissToast = useToastStore((state) => state.dismissToast)

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Уведомления"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          data-testid={`toast-${String(toast.id)}`}
          className={`pointer-events-auto flex items-start justify-between gap-2 rounded border px-3 py-2 text-sm shadow-lg ${KIND_STYLES[toast.kind]}`}
        >
          <span className="min-w-0 break-words">{toast.message}</span>
          <button
            type="button"
            aria-label="Закрыть уведомление"
            onClick={() => {
              dismissToast(toast.id)
            }}
            className="shrink-0 rounded px-1 leading-none opacity-70 hover:opacity-100"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
