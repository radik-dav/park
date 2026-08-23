import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ToastViewport, useToastStore } from './index'

describe('toast store + viewport', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useToastStore.setState({ toasts: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('показывает уведомление и авто-скрывает через 6 секунд', () => {
    render(<ToastViewport />)

    act(() => {
      useToastStore.getState().showToast('error', 'Backend недоступен')
    })

    expect(screen.getByText('Backend недоступен')).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(6000)
    })

    expect(screen.queryByText('Backend недоступен')).not.toBeInTheDocument()
  })

  it('не дублирует активное уведомление с тем же текстом', () => {
    render(<ToastViewport />)

    act(() => {
      useToastStore.getState().showToast('error', 'Одна и та же ошибка')
      useToastStore.getState().showToast('error', 'Одна и та же ошибка')
    })

    expect(screen.getAllByText('Одна и та же ошибка')).toHaveLength(1)
  })

  it('закрывается кнопкой вручную', () => {
    render(<ToastViewport />)

    act(() => {
      useToastStore.getState().showToast('info', 'Информация')
    })

    act(() => {
      screen.getByRole('button', { name: 'Закрыть уведомление' }).click()
    })

    expect(screen.queryByText('Информация')).not.toBeInTheDocument()
  })

  it('держит не больше трёх одновременных уведомлений', () => {
    render(<ToastViewport />)

    act(() => {
      useToastStore.getState().showToast('error', 'первая')
      useToastStore.getState().showToast('error', 'вторая')
      useToastStore.getState().showToast('error', 'третья')
      useToastStore.getState().showToast('error', 'четвёртая')
    })

    expect(screen.queryByText('первая')).not.toBeInTheDocument()
    expect(screen.getByText('четвёртая')).toBeInTheDocument()
    expect(useToastStore.getState().toasts).toHaveLength(3)
  })
})
