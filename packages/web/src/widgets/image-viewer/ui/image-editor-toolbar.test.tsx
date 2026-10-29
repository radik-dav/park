import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ImageEditorToolbar } from './image-editor-toolbar'

describe('ImageEditorToolbar', () => {
  it('показывает активный инструмент и русские команды', () => {
    const onToolChange = vi.fn()
    render(<ImageEditorToolbar tool="rect" canCreate={true} onToolChange={onToolChange} />)

    expect(screen.getByRole('button', { name: 'Прямоугольник (R)' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Полигон (P)' }))
    expect(onToolChange).toHaveBeenCalledWith('polygon')
  })

  it('без класса отключает создание и объясняет причину', () => {
    render(<ImageEditorToolbar tool="select" canCreate={false} onToolChange={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Точка (K)' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Выбор (V)' })).toBeEnabled()
    expect(screen.getByText('Сначала создайте класс')).toBeVisible()
  })
})
