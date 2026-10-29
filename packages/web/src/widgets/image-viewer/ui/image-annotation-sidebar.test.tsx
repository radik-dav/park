import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { useAnnotationClassesStore } from '@/features/annotation-classes'

import { useImageAnnotationStore } from '../model/use-image-annotation-store'
import { ImageAnnotationSidebar } from './image-annotation-sidebar'

describe('ImageAnnotationSidebar', () => {
  beforeEach(() => {
    useImageAnnotationStore.getState().clearAll()
    useAnnotationClassesStore.setState({
      classes: [{ id: 'car', label: 'Автомобиль', color: '#ff0000' }],
      status: 'ready',
    })
    useImageAnnotationStore.getState().replaceAll({
      objects: [
        {
          id: 'rect',
          classId: 'car',
          shape: { type: 'rect', rect: { x: 1, y: 2, width: 10, height: 20 } },
        },
      ],
      tags: [],
    })
  })

  afterEach(() => {
    useImageAnnotationStore.getState().clearAll()
    useAnnotationClassesStore.setState({ classes: [], status: 'idle' })
  })

  it('показывает тип и класс объекта, выделяет и удаляет его', () => {
    render(<ImageAnnotationSidebar />)

    expect(screen.getByText('Объекты (1)')).toBeVisible()
    expect(screen.getByText('Прямоугольник')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать объект rect' }))
    expect(useImageAnnotationStore.getState().selectedId).toBe('rect')
    fireEvent.click(screen.getByRole('button', { name: 'Удалить аннотацию rect' }))
    expect(useImageAnnotationStore.getState().objects).toEqual([])
  })

  it('выбирает класс новых объектов и переключает теги сцены', () => {
    render(<ImageAnnotationSidebar />)

    fireEvent.click(screen.getByRole('button', { name: 'Класс новых объектов' }))
    fireEvent.click(screen.getByRole('option', { name: 'Автомобиль' }))
    expect(useImageAnnotationStore.getState().activeClassId).toBe('car')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Тег Автомобиль' }))
    expect(useImageAnnotationStore.getState().tags).toEqual(['car'])
  })

  it('не скрывает менеджер классов при пустом справочнике', () => {
    useAnnotationClassesStore.setState({ classes: [], status: 'ready' })
    render(<ImageAnnotationSidebar />)

    expect(screen.getByText('Сначала создайте класс')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Классы…' })).toBeEnabled()
  })
})
