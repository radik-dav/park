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
    window.localStorage.clear()
  })

  it('login подтверждает cookie и не пишет localStorage', async () => {
    const fetchMock = mockFetchSequence(
      { status: 200, body: { user: OWNER } },
      { status: 200, body: { user: OWNER } }
    )

    await useAuthStore.getState().login('owner', 'password')

    expect(useAuthStore.getState().status).toBe('authenticated')
    expect(useAuthStore.getState().user).toEqual(OWNER)
    expect(window.localStorage.getItem('pca.auth.token')).toBeNull()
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
    expect(window.localStorage.getItem('pca.auth.token')).toBeNull()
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
    window.localStorage.setItem('pca.auth.token', 'legacy')
    mockFetchSequence({ status: 200, body: {} })

    await useAuthStore.getState().logout()

    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(useAuthStore.getState().user).toBeNull()
    expect(window.localStorage.getItem('pca.auth.token')).toBeNull()
    expect(useAppViewStore.getState().view).toBe('login')
  })

  it('logout 5xx не имитирует выход', async () => {
    useAuthStore.setState({ status: 'authenticated', user: OWNER })
    mockFetchSequence({ status: 500, body: { error: 'Ошибка' } })

    await expect(useAuthStore.getState().logout()).rejects.toThrow()
    expect(useAuthStore.getState().status).toBe('authenticated')
  })

  it('checkSession без legacy и без cookie → экран логина', async () => {
    useAuthStore.setState({ status: 'checking' })
    useAppViewStore.setState({ view: 'editor' })
    mockFetchSequence({ status: 401, body: { error: 'Требуется авторизация' } })

    await useAuthStore.getState().checkSession()

    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(useAppViewStore.getState().view).toBe('login')
  })

  it('checkSession без legacy с валидной cookie → authenticated', async () => {
    useAuthStore.setState({ status: 'checking' })
    mockFetchSequence({ status: 200, body: { user: OWNER } })

    await useAuthStore.getState().checkSession()

    expect(useAuthStore.getState().status).toBe('authenticated')
    expect(useAuthStore.getState().user).toEqual(OWNER)
  })

  it('checkSession без legacy при недоступном backend → checking + ошибка', async () => {
    useAuthStore.setState({ status: 'checking' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))

    await expect(useAuthStore.getState().checkSession()).rejects.toThrow(
      'Не удалось проверить сессию: backend недоступен'
    )
    expect(useAuthStore.getState().status).toBe('checking')
  })

  it('миграция удаляет legacy только после cookie-only me 200', async () => {
    window.localStorage.setItem('pca.auth.token', 'legacy')
    const fetchMock = mockFetchSequence(
      { status: 200, body: { user: OWNER } },
      { status: 200, body: { user: OWNER } }
    )

    await useAuthStore.getState().checkSession()

    expect(useAuthStore.getState().status).toBe('authenticated')
    expect(window.localStorage.getItem('pca.auth.token')).toBeNull()
    const firstInit = fetchMock.mock.calls[0]?.[1] as RequestInit
    const secondInit = fetchMock.mock.calls[1]?.[1] as RequestInit
    expect(new Headers(firstInit.headers).get('Authorization')).toBe('Bearer legacy')
    expect(new Headers(secondInit.headers).get('Authorization')).toBeNull()
  })

  it('миграция 200 + cookie 401 сохраняет legacy', async () => {
    window.localStorage.setItem('pca.auth.token', 'legacy')
    mockFetchSequence(
      { status: 200, body: { user: OWNER } },
      { status: 401, body: { error: 'Требуется авторизация' } }
    )

    await expect(useAuthStore.getState().checkSession()).rejects.toThrow(
      'PCA_AUTH_COOKIE_SECURE=false'
    )
    expect(window.localStorage.getItem('pca.auth.token')).toBe('legacy')
    expect(useAuthStore.getState().status).not.toBe('authenticated')
  })

  it('миграция при сетевой ошибке сохраняет legacy-токен и checking', async () => {
    window.localStorage.setItem('pca.auth.token', 'legacy')
    useAuthStore.setState({ status: 'checking' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))

    await expect(useAuthStore.getState().checkSession()).rejects.toThrow(
      'Не удалось проверить сессию: backend недоступен'
    )
    expect(window.localStorage.getItem('pca.auth.token')).toBe('legacy')
    expect(useAuthStore.getState().status).toBe('checking')
  })

  it('миграция с мёртвым legacy (401) удаляет токен и ведёт на логин', async () => {
    window.localStorage.setItem('pca.auth.token', 'dead-token')
    useAuthStore.setState({ status: 'checking' })
    useAppViewStore.setState({ view: 'editor' })
    mockFetchSequence({ status: 401, body: { error: 'Требуется авторизация' } })

    await useAuthStore.getState().checkSession()

    expect(useAuthStore.getState().status).toBe('anonymous')
    expect(window.localStorage.getItem('pca.auth.token')).toBeNull()
    expect(useAppViewStore.getState().view).toBe('login')
  })
})
