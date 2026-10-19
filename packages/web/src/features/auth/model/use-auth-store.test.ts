import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setAuthToken } from '@/shared/api'
import { useAppViewStore } from '@/shared/model/app-view-store'

import { useAuthStore } from './use-auth-store'

const OWNER = { id: 1, username: 'owner', role: 'owner' as const }

function mockFetchOnce(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('useAuthStore', () => {
  beforeEach(() => {
    window.localStorage.clear()
    useAuthStore.setState({ status: 'anonymous', user: null })
    useAppViewStore.setState({ view: 'login' })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
  })

  it('login: успех сохраняет токен и переводит в editor', async () => {
    mockFetchOnce(200, { token: 'session-token', user: OWNER })

    await useAuthStore.getState().login('owner', 'password')

    const state = useAuthStore.getState()
    expect(state.status).toBe('authenticated')
    expect(state.user).toEqual(OWNER)
    expect(window.localStorage.getItem('pca.auth.token')).toBe('session-token')
    expect(useAppViewStore.getState().view).toBe('editor')
  })

  it('login: 401 пробрасывает ошибку и не пускает', async () => {
    mockFetchOnce(401, { error: 'Неверное имя пользователя или пароль' })

    await expect(useAuthStore.getState().login('owner', 'wrong')).rejects.toThrow(
      'Неверное имя пользователя или пароль'
    )

    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(window.localStorage.getItem('pca.auth.token')).toBeNull()
  })

  it('logout: инвалидирует сессию и возвращает на экран логина', async () => {
    useAuthStore.setState({ status: 'authenticated', user: OWNER })
    useAppViewStore.setState({ view: 'editor' })
    setAuthToken('session-token')
    mockFetchOnce(200, {})

    await useAuthStore.getState().logout()

    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(useAuthStore.getState().user).toBeNull()
    expect(window.localStorage.getItem('pca.auth.token')).toBeNull()
    expect(useAppViewStore.getState().view).toBe('login')
  })

  it('checkSession без токена → экран логина', async () => {
    useAuthStore.setState({ status: 'checking' })
    useAppViewStore.setState({ view: 'editor' })

    await useAuthStore.getState().checkSession()

    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(useAppViewStore.getState().view).toBe('login')
  })

  it('checkSession с валидным токеном → authenticated', async () => {
    setAuthToken('session-token')
    useAuthStore.setState({ status: 'checking' })
    mockFetchOnce(200, { user: OWNER })

    await useAuthStore.getState().checkSession()

    expect(useAuthStore.getState().status).toBe('authenticated')
    expect(useAuthStore.getState().user).toEqual(OWNER)
  })

  it('checkSession с мёртвым токеном (401) → логин', async () => {
    setAuthToken('dead-token')
    useAuthStore.setState({ status: 'checking' })
    useAppViewStore.setState({ view: 'editor' })
    mockFetchOnce(401, { error: 'Требуется аутентификация' })

    await useAuthStore.getState().checkSession()

    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(window.localStorage.getItem('pca.auth.token')).toBeNull()
    expect(useAppViewStore.getState().view).toBe('login')
  })
})
