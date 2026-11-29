import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAppViewStore } from '@/shared/model/app-view-store'

import { useAuthStore } from './use-auth-store'

const OWNER = { id: 1, username: 'owner', role: 'owner' as const }

function mockFetchSequence(
  ...responses: readonly { status: number; body: unknown }[]
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn()
  for (const item of responses) {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(item.body), {
        status: item.status,
        headers: { 'Content-Type': 'application/json' },
      })
    )
  }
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
  })

  it('login подтверждает cookie и входит', async () => {
    const fetchMock = mockFetchSequence(
      { status: 200, body: { user: OWNER } },
      { status: 200, body: { user: OWNER } }
    )

    await useAuthStore.getState().login('owner', 'password')

    expect(useAuthStore.getState().status).toBe('authenticated')
    expect(useAuthStore.getState().user).toEqual(OWNER)
    expect(useAppViewStore.getState().view).toBe('editor')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('login 401 пробрасывает ошибку и не меняет состояние', async () => {
    const fetchMock = mockFetchSequence({
      status: 401,
      body: { error: 'Неверное имя пользователя или пароль' },
    })

    await expect(useAuthStore.getState().login('owner', 'wrong')).rejects.toThrow(
      'Неверное имя пользователя или пароль'
    )

    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(useAuthStore.getState().user).toBeNull()
    expect(useAppViewStore.getState().view).toBe('login')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('login при сетевой ошибке контрольного me показывает русское сообщение', async () => {
    const fetchMock = vi.fn()
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ user: OWNER }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetchMock)

    await expect(useAuthStore.getState().login('owner', 'password')).rejects.toThrow(
      'Нет соединения с сервером'
    )
    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('login 200 + cookie me 401 объясняет Secure misconfiguration', async () => {
    mockFetchSequence(
      { status: 200, body: { user: OWNER } },
      { status: 401, body: { error: 'Требуется авторизация' } }
    )

    await expect(useAuthStore.getState().login('owner', 'password')).rejects.toThrow(
      'PCA_AUTH_COOKIE_SECURE=false'
    )
    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('logout инвалидирует сессию и возвращает на экран логина', async () => {
    useAuthStore.setState({ status: 'authenticated', user: OWNER })
    useAppViewStore.setState({ view: 'editor' })
    mockFetchSequence({ status: 200, body: {} })

    await useAuthStore.getState().logout()

    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(useAuthStore.getState().user).toBeNull()
    expect(useAppViewStore.getState().view).toBe('login')
  })

  it('logout 5xx не имитирует выход', async () => {
    useAuthStore.setState({ status: 'authenticated', user: OWNER })
    mockFetchSequence({ status: 500, body: { error: 'Ошибка' } })

    await expect(useAuthStore.getState().logout()).rejects.toThrow()
    expect(useAuthStore.getState().status).toBe('authenticated')
  })

  it('checkSession без cookie → экран логина', async () => {
    useAuthStore.setState({ status: 'checking' })
    useAppViewStore.setState({ view: 'editor' })
    mockFetchSequence({ status: 401, body: { error: 'Требуется авторизация' } })

    await useAuthStore.getState().checkSession()

    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(useAppViewStore.getState().view).toBe('login')
  })

  it('checkSession с валидной cookie → authenticated', async () => {
    useAuthStore.setState({ status: 'checking' })
    mockFetchSequence({ status: 200, body: { user: OWNER } })

    await useAuthStore.getState().checkSession()

    expect(useAuthStore.getState().status).toBe('authenticated')
    expect(useAuthStore.getState().user).toEqual(OWNER)
  })

  it('checkSession удаляет забытый legacy-токен из localStorage', async () => {
    useAuthStore.setState({ status: 'checking' })
    window.localStorage.setItem('pca.auth.token', 'stale-token')
    mockFetchSequence({ status: 200, body: { user: OWNER } })

    await useAuthStore.getState().checkSession()

    expect(window.localStorage.getItem('pca.auth.token')).toBeNull()
    expect(useAuthStore.getState().status).toBe('authenticated')
  })

  it('checkSession при недоступном backend → checking + ошибка', async () => {
    useAuthStore.setState({ status: 'checking' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))

    await expect(useAuthStore.getState().checkSession()).rejects.toThrow(
      'Не удалось проверить сессию: backend недоступен'
    )
    expect(useAuthStore.getState().status).toBe('checking')
  })
})
