import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { ThemeToggleButton, useThemeStore } from '../index'

describe('ThemeToggleButton', () => {
  beforeEach(() => {
    useThemeStore.setState({ theme: 'dark' })
    window.localStorage.clear()
    document.documentElement.classList.add('dark')
  })

  it('переключает тему без перезагрузки: класс на <html> и персист', () => {
    render(<ThemeToggleButton />)

    expect(document.documentElement.classList.contains('dark')).toBe(true)

    act(() => {
      screen.getByRole('button', { name: 'Светлая тема' }).click()
    })

    expect(useThemeStore.getState().theme).toBe('light')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(window.localStorage.getItem('pca-theme')).toBe('light')

    act(() => {
      screen.getByRole('button', { name: 'Тёмная тема' }).click()
    })

    expect(useThemeStore.getState().theme).toBe('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(window.localStorage.getItem('pca-theme')).toBe('dark')
  })
})
