import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  message: string | null
}

/**
 * Глобальный error boundary: рендерит fallback-UI вместо падения всей страницы.
 * В dev-режиме логирует ошибку и componentStack в консоль.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false, message: null }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error),
    }
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('[ErrorBoundary]', error, info.componentStack)
    }
  }

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <main
        role="alert"
        className="flex min-h-screen items-center justify-center bg-slate-100 p-6 dark:bg-slate-950"
      >
        <div className="w-full max-w-md space-y-4 rounded border border-slate-300 bg-white p-6 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
          <h1 className="text-lg font-semibold">Произошла непредвиденная ошибка</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Приложение продолжит работу после перезагрузки страницы. Несохранённые изменения
            аннотаций могли быть синхронизированы ранее автосохранением.
          </p>
          {this.state.message !== null ? (
            <p className="break-words rounded bg-slate-100 p-2 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {this.state.message}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => {
              window.location.reload()
            }}
            className="rounded border border-slate-300 bg-white px-4 py-2 text-sm hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            Перезагрузить страницу
          </button>
        </div>
      </main>
    )
  }
}
