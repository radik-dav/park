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
      <main role="alert" className="flex min-h-screen items-center justify-center bg-base p-6">
        <div className="w-full max-w-md space-y-4 rounded-md border border-edge bg-surface p-6 text-fg">
          <h1 className="text-lg font-semibold">Произошла непредвиденная ошибка</h1>
          <p className="text-sm text-muted">
            Приложение продолжит работу после перезагрузки страницы. Несохранённые изменения
            аннотаций могли быть синхронизированы ранее автосохранением.
          </p>
          {this.state.message !== null ? (
            <p className="break-words rounded bg-raised p-2 font-mono text-xs text-danger">
              {this.state.message}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => {
              window.location.reload()
            }}
            className="rounded-md border border-edge bg-surface px-4 py-2 text-sm text-fg hover:bg-raised"
          >
            Перезагрузить страницу
          </button>
        </div>
      </main>
    )
  }
}
