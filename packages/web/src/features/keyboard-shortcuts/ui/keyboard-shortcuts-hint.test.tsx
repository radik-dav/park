import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { KeyboardShortcutsHint } from './keyboard-shortcuts-hint'

describe('KeyboardShortcutsHint', () => {
  it('отображает все горячие клавиши', () => {
    render(<KeyboardShortcutsHint />)

    const hint = screen.getByTestId('keyboard-shortcuts-hint')
    expect(hint).toBeInTheDocument()

    for (const key of ['N', 'Ctrl+D', 'Delete', 'G', 'R', 'S', '1', '3', '7', 'M', 'Esc']) {
      expect(screen.getByText(key)).toBeInTheDocument()
    }
  })
})
