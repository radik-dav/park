import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ApiError,
  apiFetch,
  readApiError,
  resetUnauthorizedHandler,
  setUnauthorizedHandler,
} from './api-client'
import { clearLegacyAuthToken, getLegacyAuthToken } from './legacy-auth-token'

interface FetchCallInit {
  readonly headers: Headers
  readonly credentials: RequestCredentials
}

function lastCallInit(fetchMock: ReturnType<typeof vi.fn>): FetchCallInit {
  const call = fetchMock.mock.calls[0]
  if (call === undefined) {
    throw new Error('fetch не вызывался')
  }
  return call[1] as FetchCallInit
}

describe('apiFetch', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    resetUnauthorizedHandler()
    window.localStorage.clear()
  })

  it('всегда передаёт credentials и сохраняет явный Authorization', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await apiFetch('/api/scenes', { headers: { Authorization: 'Bearer legacy' } })

    const init = lastCallInit(fetchMock)
    expect(init.credentials).toBe('include')
    expect(init.headers.get('Authorization')).toBe('Bearer legacy')
  })

  it('не читает pca.auth.token автоматически', async () => {
    window.localStorage.setItem('pca.auth.token', 'legacy')
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await apiFetch('/api/scenes')

    const init = lastCallInit(fetchMock)
    expect(init.headers.get('Authorization')).toBeNull()
  })

  it('сохраняет заголовки вызывающего', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await apiFetch('/api/annotations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })

    const init = lastCallInit(fetchMock)
    expect(init.headers.get('Content-Type')).toBe('application/json')
    expect(init.credentials).toBe('include')
  })

  it('manual 401 не вызывает global handler, обычный 401 вызывает', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })))

    await apiFetch('/api/auth/me', { unauthorized: 'manual' })
    expect(handler).not.toHaveBeenCalled()

    await apiFetch('/api/scenes')
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('на 200 обработчик не вызывается', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })))

    await apiFetch('/api/scenes')

    expect(handler).not.toHaveBeenCalled()
  })
})

describe('legacy-auth-token', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('читает и удаляет legacy-токен из localStorage', () => {
    expect(getLegacyAuthToken()).toBeNull()

    window.localStorage.setItem('pca.auth.token', 'abc')
    expect(getLegacyAuthToken()).toBe('abc')

    clearLegacyAuthToken()
    expect(getLegacyAuthToken()).toBeNull()
  })
})

describe('readApiError', () => {
  it('достаёт текст из тела {error}', async () => {
    const response = new Response(
      JSON.stringify({ error: 'Неверное имя пользователя или пароль' }),
      {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }
    )

    const error = await readApiError(response, 'fallback')

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(401)
    expect(error.message).toBe('Неверное имя пользователя или пароль')
  })

  it('отдаёт fallback, когда тело не JSON', async () => {
    const response = new Response('Internal Server Error', { status: 500 })

    const error = await readApiError(response, 'Внутренняя ошибка')

    expect(error.status).toBe(500)
    expect(error.message).toBe('Внутренняя ошибка')
  })
})
