import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { StatusBadge } from './status-badge'

describe('StatusBadge', () => {
  it('показывает RU-подписи статусов', () => {
    const { rerender } = render(<StatusBadge status="draft" />)
    expect(screen.getByTestId('scene-status-badge')).toHaveTextContent('Черновик')

    rerender(<StatusBadge status="in_review" />)
    expect(screen.getByTestId('scene-status-badge')).toHaveTextContent('На ревью')

    rerender(<StatusBadge status="approved" />)
    expect(screen.getByTestId('scene-status-badge')).toHaveTextContent('Принята')
  })
})
