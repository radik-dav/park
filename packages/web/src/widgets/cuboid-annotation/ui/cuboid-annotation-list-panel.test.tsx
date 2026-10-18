import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { useAnnotationClassesStore } from '@/features/annotation-classes'

import { useCuboidAnnotationStore } from '../model/use-cuboid-annotation-store'
import { CuboidAnnotationListPanel } from './cuboid-annotation-list-panel'

describe('CuboidAnnotationListPanel', () => {
  beforeEach(() => {
    useCuboidAnnotationStore.getState().clearAll()
    useAnnotationClassesStore.setState({ classes: [], status: 'ready' })
  })

  it('отображает количество в заголовке и обновляется при добавлении', () => {
    const { rerender } = render(<CuboidAnnotationListPanel />)

    expect(screen.getByRole('heading', { name: /Список аннотаций \(0\)/ })).toBeTruthy()

    useCuboidAnnotationStore.getState().addCuboid({
      classId: 'A',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    rerender(<CuboidAnnotationListPanel />)
    expect(screen.getByRole('heading', { name: /Список аннотаций \(1\)/ })).toBeTruthy()
  })

  it('кнопка «Удалить» убирает аннотацию из списка', () => {
    const idAdded = useCuboidAnnotationStore.getState().addCuboid({
      classId: 'УдалитьМеня',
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
      classId: 'Выбор',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    render(<CuboidAnnotationListPanel />)

    fireEvent.click(screen.getByRole('button', { name: /Выбор/u }))

    expect(useCuboidAnnotationStore.getState().selectedId).toBe(idAdded)
  })

  it('показывает label класса из справочника вместо сырого id', () => {
    useAnnotationClassesStore.setState({
      classes: [{ id: 'car', label: 'Автомобиль', color: '#3b82f6' }],
      status: 'ready',
    })
    useCuboidAnnotationStore.getState().addCuboid({
      classId: 'car',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })

    render(<CuboidAnnotationListPanel />)

    expect(screen.getByText('Автомобиль')).toBeTruthy()
    expect(screen.queryByText('car')).toBeNull()
  })
})
