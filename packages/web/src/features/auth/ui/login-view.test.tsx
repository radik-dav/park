import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAppViewStore } from '@/shared/model/app-view-store'

import { useAuthStore } from '../model/use-auth-store'
import { LoginView } from './login-view'

const OWNER = { id: 1, username: 'owner', role: 'owner' as const }

describe('LoginView', () => {
  beforeEach(() => {
    window.localStorage.clear()
    useAuthStore.setState({ status: 'anonymous', user: null })
    useAppViewStore.setState({ view: 'login' })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
  })

  it('отправляет логин/пароль и при успехе уходит с экрана логина', async () => {
    // login: POST /api/auth/login → контрольный GET /api/auth/me по cookie (#149).
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Response(JSON.stringify({ user: OWNER }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    )
    vi.stubGlobal('fetch', fetchMock)

    render(<LoginView />)

    fireEvent.change(screen.getByLabelText('Имя пользователя'), { target: { value: 'owner' } })
    fireEvent.change(screen.getByLabelText('Пароль'), { target: { value: 'password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }))

    await vi.waitFor(() => {
      expect(useAuthStore.getState().status).toBe('authenticated')
    })

    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string }]
    expect(url).toBe('/api/auth/login')
    expect(JSON.parse(init.body)).toEqual({ username: 'owner', password: 'password' })
    expect(useAppViewStore.getState().view).toBe('editor')
  })

  it('показывает ошибку API при неверном пароле', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Неверное имя пользователя или пароль' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    )

    render(<LoginView />)

    fireEvent.change(screen.getByLabelText('Имя пользователя'), { target: { value: 'owner' } })
    fireEvent.change(screen.getByLabelText('Пароль'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }))

    await vi.waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('Неверное имя пользователя или пароль')
    })
    expect(useAuthStore.getState().status).toBe('anonymous')
  })
})
