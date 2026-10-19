import type { ReactElement } from 'react'

import { Kbd } from '@/shared/ui/kbd'

const SHORTCUTS: readonly { keys: string; description: string }[] = [
  { keys: 'N', description: 'новый бокс' },
  { keys: 'Ctrl+D', description: 'дублировать выбранный бокс' },
  { keys: 'Delete', description: 'удалить выбранный бокс' },
  { keys: 'G', description: 'перемещение' },
  { keys: 'R', description: 'вращение' },
  { keys: 'S', description: 'масштабирование' },
  { keys: '1', description: 'вид спереди' },
  { keys: '3', description: 'вид сбоку' },
  { keys: '7', description: 'вид сверху' },
  { keys: 'M', description: 'режим измерения (два клика по облаку)' },
  { keys: 'Esc', description: 'сброс измерения / снять выделение' },
  { keys: 'Ctrl+Z', description: 'отменить' },
  { keys: 'Ctrl+Shift+Z', description: 'повторить' },
]

export function KeyboardShortcutsHint(): ReactElement {
  return (
    <section
      className="space-y-2 border-t border-edge pt-3"
      aria-label="Горячие клавиши"
      data-testid="keyboard-shortcuts-hint"
    >
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Горячие клавиши</h3>
      <ul className="space-y-1 text-xs text-muted">
        {SHORTCUTS.map((shortcut) => (
          <li key={shortcut.keys} className="flex items-center gap-2">
            <Kbd>{shortcut.keys}</Kbd>
            <span>{shortcut.description}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
