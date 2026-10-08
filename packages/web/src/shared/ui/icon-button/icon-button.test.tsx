import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { IconButton } from './icon-button'

describe('IconButton', () => {
  it('доступен по aria-label и обрабатывает клик', () => {
    const onClick = vi.fn()
    render(
      <IconButton label="Отменить (Ctrl+Z)" onClick={onClick}>
        <svg data-testid="icon" />
      </IconButton>
    )

    const button = screen.getByRole('button', { name: 'Отменить (Ctrl+Z)' })
    expect(screen.getByTestId('icon')).toBeInTheDocument()
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('disabled блокирует клик', () => {
    const onClick = vi.fn()
    render(
      <IconButton label="Повторить" disabled onClick={onClick}>
        <svg />
      </IconButton>
    )

    expect(screen.getByRole('button', { name: 'Повторить' })).toBeDisabled()
  })
})
