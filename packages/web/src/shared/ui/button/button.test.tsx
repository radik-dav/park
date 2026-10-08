import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { Button } from './button'

describe('Button', () => {
  it('рендерит текст и обрабатывает клик', () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Нажми</Button>)

    fireEvent.click(screen.getByRole('button', { name: 'Нажми' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('primary-вариант использует accent-токены', () => {
    render(<Button variant="primary">Добавить бокс</Button>)

    const button = screen.getByRole('button', { name: 'Добавить бокс' })
    expect(button.className).toContain('bg-accent')
    expect(button.className).toContain('text-accent-fg')
  })

  it('disabled блокирует клик и ставит cursor-not-allowed', () => {
    const onClick = vi.fn()
    render(
      <Button disabled onClick={onClick}>
        Недоступно
      </Button>
    )

    const button = screen.getByRole('button', { name: 'Недоступно' })
    expect(button).toBeDisabled()
    expect(button.className).toContain('disabled:cursor-not-allowed')
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })
})
