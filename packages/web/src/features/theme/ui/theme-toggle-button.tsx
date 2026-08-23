import type { ReactElement } from 'react'

import { useThemeStore } from '../model/use-theme-store'

const LABELS = {
  dark: 'Светлая тема',
  light: 'Тёмная тема',
} as const

export function ThemeToggleButton(): ReactElement {
  const theme = useThemeStore((state) => state.theme)
  const toggleTheme = useThemeStore((state) => state.toggleTheme)

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-pressed={theme === 'dark'}
      className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
    >
      {LABELS[theme]}
    </button>
  )
}
