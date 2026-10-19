import { create } from 'zustand'

import { getAuthToken, setAuthToken, setUnauthorizedHandler } from '@/shared/api'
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
  /** Проверка сохранённого токена при старте приложения. */
  readonly checkSession: () => Promise<void>
}

function resetToLogin(): void {
  setAuthToken(null)
  useAuthStore.setState({ status: 'anonymous', user: null })
  useAppViewStore.getState().openLogin()
}

export const useAuthStore = create<AuthState>((set) => ({
  status: getAuthToken() === null ? 'anonymous' : 'checking',
  user: null,

  login: async (username, password) => {
    const { token, user } = await loginRequest(username, password)
    setAuthToken(token)
    set({ status: 'authenticated', user })
    useAppViewStore.getState().openEditor()
  },

  logout: async () => {
    await logoutRequest()
    resetToLogin()
  },

  checkSession: async () => {
    if (getAuthToken() === null) {
      resetToLogin()
      return
    }

    try {
      const user = await fetchCurrentUser()
      if (user === null) {
        // 401 уже обработан apiFetch → handleUnauthorized; на всякий случай:
        resetToLogin()
        return
      }
      set({ status: 'authenticated', user })
    } catch {
      // Backend недоступен: не разлогиниваем (токен может быть валиден),
      // но и не пускаем дальше — остаёмся на checking с ошибкой в UI.
      set({ status: 'checking', user: null })
      throw new Error('Не удалось проверить сессию: backend недоступен')
    }
  },
}))

// 401 от любого API-запроса → сессия мертва, возвращаемся на экран логина.
// Регистрация на уровне модуля: shared/api не импортирует features (FSD).
setUnauthorizedHandler(() => {
  resetToLogin()
})
