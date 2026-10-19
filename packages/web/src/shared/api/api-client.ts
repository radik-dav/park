import { buildApiUrl } from './base-url'

/**
 * Ключ сессионного токена в localStorage (issue #58).
 * Shared-слой читает токен напрямую из localStorage, чтобы не импортировать
 * features/auth (FSD: shared не знает о верхних слоях).
 */
export const AUTH_TOKEN_STORAGE_KEY = 'pca.auth.token'

export function getAuthToken(): string | null {
  return window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)
}

export function setAuthToken(token: string | null): void {
  if (token === null) {
    window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY)
  } else {
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token)
  }
}

/** Ошибка API с HTTP-статусом; message — текст из тела {error} либо fallback. */
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

type UnauthorizedHandler = () => void

let unauthorizedHandler: UnauthorizedHandler | null = null

/**
 * Регистрирует реакцию на 401 (features/auth при инициализации).
 * Вызывается на каждый ответ 401: сессия мертва → локальный logout.
 */
export function setUnauthorizedHandler(handler: UnauthorizedHandler): void {
  unauthorizedHandler = handler
}

/** Сброс обработчика — для изоляции тестов. */
export function resetUnauthorizedHandler(): void {
  unauthorizedHandler = null
}

/**
 * fetch к backend API: подставляет baseUrl и Bearer-токен,
 * на 401 вызывает зарегистрированный обработчик (сессия истекла).
 */
export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers)
  const token = getAuthToken()
  if (token !== null) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const response = await fetch(buildApiUrl(path), { ...init, headers })
  if (response.status === 401) {
    unauthorizedHandler?.()
  }
  return response
}

/** Достаёт текст ошибки из ответа API ({error: "..."}) с fallback. */
export async function readApiError(response: Response, fallback: string): Promise<ApiError> {
  try {
    const body = (await response.json()) as { error?: unknown }
    if (typeof body.error === 'string' && body.error.length > 0) {
      return new ApiError(response.status, body.error)
    }
  } catch {
    // Тело не JSON — отдаём fallback.
  }
  return new ApiError(response.status, fallback)
}
