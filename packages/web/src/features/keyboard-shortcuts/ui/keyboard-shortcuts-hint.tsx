import type { ReactElement } from 'react'

const SHORTCUTS: readonly { keys: string; description: string }[] = [
  { keys: 'N', description: 'новый бокс' },
  { keys: 'Delete', description: 'удалить выбранный бокс' },
  { keys: 'G', description: 'перемещение' },
  { keys: 'R', description: 'вращение' },
  { keys: 'S', description: 'масштабирование' },
  { keys: 'Esc', description: 'снять выделение' },
  { keys: 'Ctrl+Z', description: 'отменить' },
  { keys: 'Ctrl+Shift+Z', description: 'повторить' },
]

export function KeyboardShortcutsHint(): ReactElement {
  return (
    <section
      className="space-y-2 border-t border-slate-300 pt-3 dark:border-slate-700"
      aria-label="Горячие клавиши"
      data-testid="keyboard-shortcuts-hint"
    >
      <h3 className="text-sm font-medium text-slate-700 dark:text-slate-300">Горячие клавиши</h3>
      <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
        {SHORTCUTS.map((shortcut) => (
          <li key={shortcut.keys} className="flex items-center gap-2">
            <kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200">
              {shortcut.keys}
            </kbd>
            <span>{shortcut.description}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
