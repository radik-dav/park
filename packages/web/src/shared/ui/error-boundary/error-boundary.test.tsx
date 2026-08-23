import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ErrorBoundary } from './error-boundary'

function Boom(): React.ReactElement {
  throw new Error('всё сломалось')
}

describe('ErrorBoundary', () => {
  it('показывает fallback UI вместо падения всей страницы', () => {
    // React логирует ошибки упавших компонентов в console.error — глушим в тесте.
    const noop = vi.fn()
    vi.spyOn(console, 'error').mockImplementation(noop)

    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>
    )

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('Произошла непредвиденная ошибка')).toBeInTheDocument()
    expect(screen.getByText('всё сломалось')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Перезагрузить страницу' })).toBeInTheDocument()
  })

  it('рендерит детей без ошибок как есть', () => {
    render(
      <ErrorBoundary>
        <p>Всё хорошо</p>
      </ErrorBoundary>
    )

    expect(screen.getByText('Всё хорошо')).toBeInTheDocument()
  })
})
