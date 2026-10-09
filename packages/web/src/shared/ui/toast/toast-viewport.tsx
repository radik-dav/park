import type { ReactElement } from 'react'

import { useToastStore, type ToastKind } from './toast-store'

const KIND_STYLES = {
  error: 'border-danger/40 bg-surface text-danger',
  success: 'border-accent/40 bg-surface text-fg',
  info: 'border-edge bg-surface text-fg',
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
