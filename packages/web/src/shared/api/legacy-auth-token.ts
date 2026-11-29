/**
 * Доступ к legacy Bearer-токену (`pca.auth.token`, issue #58) на переходный
 * период миграции на HttpOnly-cookie (#149). Единственный модуль, который
 * читает localStorage-ключ; новых записей токена не происходит — токен
 * только дочитывается для миграции и удаляется после подтверждения cookie.
 */
const LEGACY_AUTH_TOKEN_KEY = 'pca.auth.token'

export function getLegacyAuthToken(): string | null {
  return window.localStorage.getItem(LEGACY_AUTH_TOKEN_KEY)
}

export function clearLegacyAuthToken(): void {
  window.localStorage.removeItem(LEGACY_AUTH_TOKEN_KEY)
}
