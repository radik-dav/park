import { useState, type ReactElement, type SyntheticEvent } from 'react'

import { Button } from '@/shared/ui/button'

import { useAuthStore } from '../model/use-auth-store'

/**
 * Экран входа (issue #58). Единственный путь в приложение без токена.
 * Тексты — на русском (правило проекта).
 */
export function LoginView(): ReactElement {
  const login = useAuthStore((state) => state.login)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (isSubmitting) {
      return
    }

    setIsSubmitting(true)
    setError(null)
    try {
      await login(username.trim(), password)
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Не удалось войти')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="flex h-screen items-center justify-center bg-base text-fg">
      <form
        className="flex w-full max-w-sm flex-col gap-4 rounded-lg border border-edge bg-surface p-8"
        onSubmit={(event) => void handleSubmit(event)}
      >
        <div className="flex flex-col gap-1">
          <h1 className="text-lg font-semibold">ПАРК</h1>
          <p className="text-sm text-muted">Платформа аннотирования и разметки контента</p>
          <p className="text-sm text-muted">Войдите, чтобы продолжить</p>
        </div>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-muted">Имя пользователя</span>
          <input
            type="text"
            autoComplete="username"
            required
            value={username}
            onChange={(event) => {
              setUsername(event.target.value)
            }}
            className="rounded-md border border-edge bg-base px-3 py-2 text-fg outline-none focus:border-accent"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-muted">Пароль</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
            }}
            className="rounded-md border border-edge bg-base px-3 py-2 text-fg outline-none focus:border-accent"
          />
        </label>

        {error !== null ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}

        <Button variant="primary" type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Вход…' : 'Войти'}
        </Button>
      </form>
    </main>
  )
}
