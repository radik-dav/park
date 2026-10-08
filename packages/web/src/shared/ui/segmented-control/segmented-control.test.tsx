import { fireEvent, render, screen } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { describe, expect, it } from 'vitest'

import { SegmentedControl, type SegmentedControlOption } from './segmented-control'

type Mode = 'translate' | 'rotate' | 'scale'

const OPTIONS: readonly SegmentedControlOption<Mode>[] = [
  { value: 'translate', label: 'Перемещение (G)', icon: <span>T</span> },
  { value: 'rotate', label: 'Вращение (R)', icon: <span>R</span> },
  { value: 'scale', label: 'Масштаб (S)', icon: <span>S</span> },
]

function Harness(): ReactElement {
  const [mode, setMode] = useState<Mode>('translate')
  return (
    <SegmentedControl
      ariaLabel="Режим манипулятора"
      options={OPTIONS}
      value={mode}
      onChange={setMode}
    />
  )
}

describe('SegmentedControl', () => {
  it('переключает значение по клику', () => {
    render(<Harness />)

    const group = screen.getByRole('radiogroup', { name: 'Режим манипулятора' })
    expect(group).toBeInTheDocument()

    const translate = screen.getByRole('radio', { name: 'Перемещение (G)' })
    const rotate = screen.getByRole('radio', { name: 'Вращение (R)' })
    expect(translate).toHaveAttribute('aria-checked', 'true')
    expect(rotate).toHaveAttribute('aria-checked', 'false')

    fireEvent.click(rotate)
    expect(rotate).toHaveAttribute('aria-checked', 'true')
    expect(translate).toHaveAttribute('aria-checked', 'false')
  })
})
