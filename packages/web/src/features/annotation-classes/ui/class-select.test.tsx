import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAnnotationClassesStore } from '../model/annotation-classes-store'
import { ClassSelect } from './class-select'

const CLASSES = [
  { id: 'car', label: 'Автомобиль', color: '#3b82f6' },
  { id: 'pedestrian', label: 'Пешеход', color: '#ef4444' },
]

describe('ClassSelect', () => {
  beforeEach(() => {
    useAnnotationClassesStore.setState({ classes: CLASSES, status: 'ready' })
    vi.restoreAllMocks()
  })

  it('показывает текущий класс и открывает список', () => {
    render(<ClassSelect value="car" onChange={() => undefined} />)

    const trigger = screen.getByRole('button', { name: 'Класс аннотации' })
    expect(trigger.textContent).toContain('Автомобиль')

    fireEvent.click(trigger)

    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Автомобиль' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Пешеход' })).toBeTruthy()
  })

  it('выбор пункта вызывает onChange и закрывает список', () => {
    const onChange = vi.fn()
    render(<ClassSelect value="car" onChange={onChange} />)

    fireEvent.click(screen.getByRole('button', { name: 'Класс аннотации' }))
    fireEvent.click(screen.getByRole('option', { name: 'Пешеход' }))

    expect(onChange).toHaveBeenCalledWith('pedestrian')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('неизвестный classId показывается сырым текстом', () => {
    render(<ClassSelect value="legacy-label" onChange={() => undefined} />)

    expect(screen.getByRole('button', { name: 'Класс аннотации' }).textContent).toContain(
      'legacy-label'
    )
  })

  it('«+ Новый класс» создаёт класс и выбирает его', async () => {
    const onChange = vi.fn()
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'tram', label: 'Трамвай', color: '#aa00ff' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    render(<ClassSelect value="car" onChange={onChange} />)

    fireEvent.click(screen.getByRole('button', { name: 'Класс аннотации' }))
    fireEvent.click(screen.getByRole('button', { name: '+ Новый класс' }))
    fireEvent.change(screen.getByLabelText('Название нового класса'), {
      target: { value: 'Трамвай' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }))

    await vi.waitFor(() => {
      expect(onChange).toHaveBeenCalledWith('tram')
    })
    vi.unstubAllGlobals()
  })
})
