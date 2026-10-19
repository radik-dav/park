import { apiFetch, readApiError } from '@/shared/api'

/** Пользователь, возвращаемый API аутентификации (issue #58). */
export interface AuthUser {
  readonly id: number
  readonly username: string
  readonly role: 'owner' | 'annotator'
}

interface LoginResponse {
  readonly token: string
  readonly user: AuthUser
}

/** Обмен логин/пароль на сессионный токен. 401 → ApiError с текстом API. */
export async function loginRequest(username: string, password: string): Promise<LoginResponse> {
  const response = await apiFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })

  if (!response.ok) {
    throw await readApiError(response, 'Не удалось войти: проверьте доступность backend')
  }

  return (await response.json()) as LoginResponse
}

/** Текущий пользователь по токену; null — токен недействителен. */
export async function fetchCurrentUser(): Promise<AuthUser | null> {
  const response = await apiFetch('/api/auth/me')

  if (response.status === 401) {
    return null
  }

  if (!response.ok) {
    throw await readApiError(response, 'Не удалось проверить сессию')
  }

  const body = (await response.json()) as { user: AuthUser }
  return body.user
}

/** Инвалидация сессии на сервере (best-effort). */
export async function logoutRequest(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' })
  } catch {
    // Сеть недоступна — локальный logout всё равно состоится.
  }
}
