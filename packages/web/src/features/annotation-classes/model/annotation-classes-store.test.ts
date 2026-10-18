import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ClassDefinition } from '@/entities/annotation-class'

import { useAnnotationClassesStore } from './annotation-classes-store'

const CAR: ClassDefinition = { id: 'car', label: 'Автомобиль', color: '#3b82f6' }
const PEDESTRIAN: ClassDefinition = { id: 'pedestrian', label: 'Пешеход', color: '#ef4444' }

function parseRequestBody(init?: RequestInit): { id?: string; label: string; color: string } {
  const raw = typeof init?.body === 'string' ? init.body : '{}'
  return JSON.parse(raw) as { id?: string; label: string; color: string }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('useAnnotationClassesStore', () => {
  beforeEach(() => {
    useAnnotationClassesStore.setState({ classes: [], status: 'idle' })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('refresh заполняет список и статус ready', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse([PEDESTRIAN, CAR])))

    await useAnnotationClassesStore.getState().refresh()

    const state = useAnnotationClassesStore.getState()
    expect(state.status).toBe('ready')
    expect(state.classes.map((item) => item.id)).toEqual(['car', 'pedestrian'])
  })

  it('refresh при ошибке сети → status error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))

    await useAnnotationClassesStore.getState().refresh()

    expect(useAnnotationClassesStore.getState().status).toBe('error')
  })

  it('createClass добавляет созданный класс в список', async () => {
    useAnnotationClassesStore.setState({ classes: [CAR], status: 'ready' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(PEDESTRIAN, 201)))

    const created = await useAnnotationClassesStore.getState().createClass({
      label: 'Пешеход',
      color: '#ef4444',
    })

    expect(created?.id).toBe('pedestrian')
    expect(useAnnotationClassesStore.getState().classes.map((item) => item.id)).toEqual([
      'car',
      'pedestrian',
    ])
  })

  it('createClass при ошибке возвращает null и не меняет список', async () => {
    useAnnotationClassesStore.setState({ classes: [CAR], status: 'ready' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'дубликат' }, 409)))

    const created = await useAnnotationClassesStore.getState().createClass({ label: 'Дубликат' })

    expect(created).toBeNull()
    expect(useAnnotationClassesStore.getState().classes).toEqual([CAR])
  })

  it('updateClass оптимистичен и откатывается при ошибке', async () => {
    useAnnotationClassesStore.setState({ classes: [CAR], status: 'ready' })
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: 'сервер недоступен' }, 500))
    )

    await useAnnotationClassesStore.getState().updateClass('car', {
      label: 'Машина',
      color: '#000000',
    })

    expect(useAnnotationClassesStore.getState().classes).toEqual([CAR])
  })

  it('deleteClass удаляет оптимистично и откатывается при ошибке', async () => {
    useAnnotationClassesStore.setState({ classes: [CAR, PEDESTRIAN], status: 'ready' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 500 })))

    await useAnnotationClassesStore.getState().deleteClass('car')

    expect(useAnnotationClassesStore.getState().classes).toEqual([CAR, PEDESTRIAN])
  })

  it('ensureClassForLabel находит существующий класс по label', async () => {
    useAnnotationClassesStore.setState({ classes: [CAR], status: 'ready' })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const id = await useAnnotationClassesStore.getState().ensureClassForLabel('Автомобиль')

    expect(id).toBe('car')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('ensureClassForLabel регистрирует новый класс со slug из label', async () => {
    useAnnotationClassesStore.setState({ classes: [], status: 'ready' })
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const body = parseRequestBody(init)
      expect(url).toBe('/api/classes')
      expect(body.id).toBe('tram')
      return Promise.resolve(
        jsonResponse({ id: body.id, label: body.label, color: body.color }, 201)
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const id = await useAnnotationClassesStore.getState().ensureClassForLabel('Tram')

    expect(id).toBe('tram')
  })

  it('ensureClassForLabel при занятом slug не передаёт id (сгенерирует backend)', async () => {
    useAnnotationClassesStore.setState({
      classes: [{ id: 'tram', label: 'Трамвай', color: '#111111' }],
      status: 'ready',
    })
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const body = parseRequestBody(init)
      expect(body.id).toBeUndefined()
      return Promise.resolve(
        jsonResponse({ id: 'tram-2', label: body.label, color: body.color }, 201)
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const id = await useAnnotationClassesStore.getState().ensureClassForLabel('Tram')

    expect(id).toBe('tram-2')
  })

  it('ensureClassFromDefinition регистрирует только отсутствующие классы', async () => {
    useAnnotationClassesStore.setState({ classes: [CAR], status: 'ready' })
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ...PEDESTRIAN }, 201))
    vi.stubGlobal('fetch', fetchMock)

    await useAnnotationClassesStore.getState().ensureClassFromDefinition(CAR)
    expect(fetchMock).not.toHaveBeenCalled()

    await useAnnotationClassesStore.getState().ensureClassFromDefinition(PEDESTRIAN)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
