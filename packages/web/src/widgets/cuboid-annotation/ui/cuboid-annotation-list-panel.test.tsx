import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { useCuboidAnnotationStore } from '../model/use-cuboid-annotation-store'
import { CuboidAnnotationListPanel } from './cuboid-annotation-list-panel'

describe('CuboidAnnotationListPanel', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
  })

  it('отображает количество в заголовке и обновляется при добавлении', () => {
    const { rerender } = render(<CuboidAnnotationListPanel />)

    expect(screen.getByRole('heading', { name: /Список аннотаций \(0\)/ })).toBeTruthy()

    useCuboidAnnotationStore.getState().addCuboid({
      className: 'A',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    rerender(<CuboidAnnotationListPanel />)
    expect(screen.getByRole('heading', { name: /Список аннотаций \(1\)/ })).toBeTruthy()
  })

  it('кнопка «Удалить» убирает аннотацию из списка', () => {
    const idAdded = useCuboidAnnotationStore.getState().addCuboid({
      className: 'УдалитьМеня',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    render(<CuboidAnnotationListPanel />)
    expect(screen.getByRole('heading', { name: /Список аннотаций \(1\)/ })).toBeTruthy()

    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(`Удалить аннотацию ${idAdded}`, 'u') })
    )

    expect(screen.getByRole('heading', { name: /Список аннотаций \(0\)/ })).toBeTruthy()

    expect(useCuboidAnnotationStore.getState().cuboids).toHaveLength(0)
  })

  it('клик по строке задаёт выбор в сторе', () => {
    const idAdded = useCuboidAnnotationStore.getState().addCuboid({
      className: 'Выбор',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    render(<CuboidAnnotationListPanel />)

    fireEvent.click(screen.getByRole('button', { name: /Класс: Выбор/u }))

    expect(useCuboidAnnotationStore.getState().selectedId).toBe(idAdded)
  })
})
