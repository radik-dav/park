import { Moon, Sun } from 'lucide-react'
import type { ReactElement } from 'react'

import { IconButton } from '@/shared/ui/icon-button'

import { useThemeStore } from '../model/use-theme-store'

const LABELS = {
  dark: 'Светлая тема',
  light: 'Тёмная тема',
} as const

export function ThemeToggleButton(): ReactElement {
  const theme = useThemeStore((state) => state.theme)
  const toggleTheme = useThemeStore((state) => state.toggleTheme)

  return (
    <IconButton label={LABELS[theme]} aria-pressed={theme === 'dark'} onClick={toggleTheme}>
      {theme === 'dark' ? (
        <Sun size={16} aria-hidden="true" />
      ) : (
        <Moon size={16} aria-hidden="true" />
      )}
    </IconButton>
  )
}
