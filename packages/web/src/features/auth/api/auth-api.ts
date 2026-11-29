import { apiFetch, readApiError } from '@/shared/api'

/** Пользователь, возвращаемый API аутентификации (issue #58). */
export interface AuthUser {
  readonly id: number
  readonly username: string
  readonly role: 'owner' | 'annotator'
}

interface LoginResponse {
  readonly user: AuthUser
}

const NETWORK_ERROR = 'Нет соединения с сервером: проверьте сеть и повторите попытку'

async function fetchOrNetworkError(
  input: string,
  init: Parameters<typeof apiFetch>[1]
): Promise<Response> {
  try {
    return await apiFetch(input, init)
  } catch {
    throw new Error(NETWORK_ERROR)
  }
}

/**
 * Вход: сервер выставляет HttpOnly-cookie сессии и возвращает пользователя
 * без токена (#149). 401 → ApiError с текстом API.
 */
export async function loginRequest(username: string, password: string): Promise<LoginResponse> {
  const response = await fetchOrNetworkError('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
    unauthorized: 'manual',
  })

  if (!response.ok) {
    throw await readApiError(response, 'Не удалось войти: проверьте доступность backend')
  }

  return (await response.json()) as LoginResponse
}

/**
 * Текущий пользователь по cookie-сессии; null — сессия недействительна.
 * legacyToken — Bearer уже выданной сессии на переходный период (#149).
 */
export async function fetchCurrentUser(legacyToken?: string): Promise<AuthUser | null> {
  const response = await fetchOrNetworkError('/api/auth/me', {
    ...(legacyToken === undefined ? {} : { headers: { Authorization: `Bearer ${legacyToken}` } }),
    unauthorized: 'manual',
  })

  if (response.status === 401) {
    return null
  }

  if (!response.ok) {
    throw await readApiError(response, 'Не удалось проверить сессию')
  }

  const body = (await response.json()) as { user: AuthUser }
  return body.user
}

/** Инвалидация сессии на сервере; ошибки пробрасываются вызывающему. */
export async function logoutRequest(): Promise<void> {
  const response = await fetchOrNetworkError('/api/auth/logout', {
    method: 'POST',
    unauthorized: 'manual',
  })

  if (!response.ok) {
    throw await readApiError(response, 'Не удалось выйти: повторите попытку')
  }
}
