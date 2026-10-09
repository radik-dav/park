import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { StatusBar, StatusBarItem } from './status-bar'

describe('StatusBar', () => {
  it('рендерит элементы статуса в contentinfo', () => {
    render(
      <StatusBar>
        <StatusBarItem>demo-scene.pcd</StatusBarItem>
        <StatusBarItem>Точек: 5350</StatusBarItem>
      </StatusBar>
    )

    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
    expect(screen.getByText('demo-scene.pcd')).toBeInTheDocument()
    expect(screen.getByText('Точек: 5350')).toBeInTheDocument()
  })
})
