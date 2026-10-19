import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ApiError,
  apiFetch,
  getAuthToken,
  readApiError,
  resetUnauthorizedHandler,
  setAuthToken,
  setUnauthorizedHandler,
} from './api-client'

interface FetchCallInit {
  readonly headers: Headers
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

  it('добавляет Bearer-токен из localStorage', async () => {
    setAuthToken('token-123')
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await apiFetch('/api/scenes')

    const init = lastCallInit(fetchMock)
    expect(init.headers.get('Authorization')).toBe('Bearer token-123')
  })

  it('без токена заголовок Authorization не ставится', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await apiFetch('/api/scenes')

    const init = lastCallInit(fetchMock)
    expect(init.headers.get('Authorization')).toBeNull()
  })

  it('сохраняет заголовки вызывающего и добавляет Authorization', async () => {
    setAuthToken('token-xyz')
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await apiFetch('/api/annotations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })

    const init = lastCallInit(fetchMock)
    expect(init.headers.get('Content-Type')).toBe('application/json')
    expect(init.headers.get('Authorization')).toBe('Bearer token-xyz')
  })

  it('на 401 вызывает зарегистрированный обработчик', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })))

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

describe('setAuthToken/getAuthToken', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('сохраняет и удаляет токен в localStorage', () => {
    expect(getAuthToken()).toBeNull()

    setAuthToken('abc')
    expect(getAuthToken()).toBe('abc')

    setAuthToken(null)
    expect(getAuthToken()).toBeNull()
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
