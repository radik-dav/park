import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'

import { ViewerToolbar } from './viewer-toolbar'

describe('ViewerToolbar', () => {
  afterEach(() => {
    useCuboidAnnotationStore.getState().setTransformMode('translate')
  })

  it('переключает режим манипулятора через сегмент-контрол', () => {
    render(<ViewerToolbar disabled={false} onAddCuboid={vi.fn()} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Вращение (R)' }))
    expect(useCuboidAnnotationStore.getState().transformMode).toBe('rotate')

    fireEvent.click(screen.getByRole('radio', { name: 'Масштаб (S)' }))
    expect(useCuboidAnnotationStore.getState().transformMode).toBe('scale')
  })

  it('вызывает onAddCuboid по кнопке «Добавить бокс»', () => {
    const onAddCuboid = vi.fn()
    render(<ViewerToolbar disabled={false} onAddCuboid={onAddCuboid} />)

    fireEvent.click(screen.getByRole('button', { name: 'Добавить бокс' }))
    expect(onAddCuboid).toHaveBeenCalledTimes(1)
  })

  it('disabled без сцены', () => {
    render(<ViewerToolbar disabled onAddCuboid={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Добавить бокс' })).toBeDisabled()
  })
})
