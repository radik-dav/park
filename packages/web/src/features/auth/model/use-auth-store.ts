import { create } from 'zustand'

import { setUnauthorizedHandler } from '@/shared/api'
import { useAppViewStore } from '@/shared/model/app-view-store'

import { fetchCurrentUser, loginRequest, logoutRequest, type AuthUser } from '../api/auth-api'

export type AuthStatus = 'checking' | 'anonymous' | 'authenticated'

interface AuthState {
  readonly status: AuthStatus
  readonly user: AuthUser | null
  /** Вход: успех → authenticated + editor; ошибка → Error с RU-текстом. */
  readonly login: (username: string, password: string) => Promise<void>
  /** Выход: инвалидация сессии на сервере + локальный сброс → экран логина. */
  readonly logout: () => Promise<void>
  /** Проверка сессии при старте приложения (cookie). */
  readonly checkSession: () => Promise<void>
}

const COOKIE_REJECTED_ERROR =
  'Браузер не принял сессионную cookie. Для HTTP без HTTPS администратору нужно задать PCA_AUTH_COOKIE_SECURE=false'
const BACKEND_UNAVAILABLE_ERROR = 'Не удалось проверить сессию: backend недоступен'

function resetToLogin(): void {
  useAuthStore.setState({ status: 'anonymous', user: null })
  useAppViewStore.getState().openLogin()
}

/** Контрольный me по cookie: подтверждает, что браузер принял и шлёт cookie. */
async function requireCookieUser(): Promise<AuthUser> {
  const user = await fetchCurrentUser()
  if (user === null) {
    throw new Error(COOKIE_REJECTED_ERROR)
  }
  return user
}

export const useAuthStore = create<AuthState>((set) => ({
  status: 'checking',
  user: null,

  login: async (username, password) => {
    await loginRequest(username, password)
    const user = await requireCookieUser()
    set({ status: 'authenticated', user })
    useAppViewStore.getState().openEditor()
  },

  logout: async () => {
    await logoutRequest()
    resetToLogin()
  },

  checkSession: async () => {
    // Старые установки могли оставить Bearer-токен в localStorage. Bearer больше
    // не принимается — удаляем секрет из зоны доступа JS; пользователь войдёт заново.
    try {
      window.localStorage.removeItem('pca.auth.token')
    } catch {
      // localStorage недоступен — чистить нечего, продолжаем проверку сессии
    }
    try {
      const user = await fetchCurrentUser()
      if (user === null) {
        resetToLogin()
        return
      }
      set({ status: 'authenticated', user })
      useAppViewStore.getState().openEditor()
    } catch {
      // Backend недоступен — остаёмся на checking с ошибкой в UI.
      set({ status: 'checking', user: null })
      throw new Error(BACKEND_UNAVAILABLE_ERROR)
    }
  },
}))

// 401 от любого API-запроса → сессия мертва, возвращаемся на экран логина.
// Ручные auth-запросы (unauthorized: 'manual') сюда не попадают.
// Регистрация на уровне модуля: shared/api не импортирует features (FSD).
setUnauthorizedHandler(() => {
  resetToLogin()
})
