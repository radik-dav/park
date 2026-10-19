import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAnnotationClassesStore } from '../model/annotation-classes-store'
import { ClassesManagerDialog } from './classes-manager-dialog'

const CLASSES = [
  { id: 'car', label: 'Автомобиль', color: '#3b82f6' },
  { id: 'pedestrian', label: 'Пешеход', color: '#ef4444' },
]

describe('ClassesManagerDialog', () => {
  beforeEach(() => {
    useAnnotationClassesStore.setState({ classes: CLASSES, status: 'ready' })
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('рендерит список классов с названиями и slug', () => {
    render(<ClassesManagerDialog onClose={() => undefined} />)

    expect(screen.getByDisplayValue('Автомобиль')).toBeTruthy()
    expect(screen.getByDisplayValue('Пешеход')).toBeTruthy()
    expect(screen.getByText('car')).toBeTruthy()
    expect(screen.getByText('pedestrian')).toBeTruthy()
  })

  it('удаление спрашивает подтверждение и зовёт deleteClass', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    render(<ClassesManagerDialog onClose={() => undefined} />)

    fireEvent.click(screen.getByRole('button', { name: 'Удалить класс Автомобиль' }))

    expect(screen.getByText('Удалить класс «Автомобиль»?')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }))

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/classes/car',
        expect.objectContaining({ method: 'DELETE' })
      )
    })
    expect(useAnnotationClassesStore.getState().classes.map((item) => item.id)).toEqual([
      'pedestrian',
    ])
  })

  it('«Добавить класс» открывает форму и создаёт класс', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'tram', label: 'Трамвай', color: '#f59e0b' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    render(<ClassesManagerDialog onClose={() => undefined} />)

    fireEvent.click(screen.getByRole('button', { name: '+ Добавить класс' }))
    fireEvent.change(screen.getByLabelText('Название нового класса'), {
      target: { value: 'Трамвай' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }))

    await vi.waitFor(() => {
      expect(useAnnotationClassesStore.getState().classes.some((item) => item.id === 'tram')).toBe(
        true
      )
    })
  })

  it('правка названия коммитится по blur через PUT', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'car', label: 'Машина', color: '#3b82f6' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    render(<ClassesManagerDialog onClose={() => undefined} />)

    const input = screen.getByDisplayValue('Автомобиль')
    fireEvent.change(input, { target: { value: 'Машина' } })
    fireEvent.blur(input)

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/classes/car',
        expect.objectContaining({ method: 'PUT' })
      )
    })
  })
})
