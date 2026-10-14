import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ConfirmDialog } from './confirm-dialog'

describe('ConfirmDialog', () => {
  it('вызывает onConfirm по кнопке подтверждения', () => {
    const onConfirm = vi.fn()
    render(
      <ConfirmDialog
        title="Удалить сцену?"
        confirmLabel="Удалить"
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }))

    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('вызывает onCancel по кнопке отмены', () => {
    const onCancel = vi.fn()
    render(
      <ConfirmDialog
        title="Удалить сцену?"
        confirmLabel="Удалить"
        onConfirm={vi.fn()}
        onCancel={onCancel}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))

    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
