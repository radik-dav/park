import { buildApiUrl } from './base-url'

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

export interface ApiFetchInit extends RequestInit {
  /**
   * Реакция на 401: 'global' (по умолчанию) — вызвать зарегистрированный
   * обработчик (сессия истекла); 'manual' — вызывающий обрабатывает сам
   * (auth-запросы login/me/logout).
   */
  readonly unauthorized?: 'global' | 'manual'
}

/**
 * fetch к backend API: подставляет baseUrl и credentials (сессионная
 * HttpOnly-cookie, issue #149), на 401 вызывает зарегистрированный обработчик.
 * Authorization-заголовок автоматически не ставится — legacy Bearer передаётся
 * только явно вызывающим кодом.
 */
export async function apiFetch(path: string, init: ApiFetchInit = {}): Promise<Response> {
  const { unauthorized = 'global', ...requestInit } = init
  const headers = new Headers(requestInit.headers)

  const response = await fetch(buildApiUrl(path), {
    ...requestInit,
    credentials: 'include',
    headers,
  })
  if (response.status === 401 && unauthorized === 'global') {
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
