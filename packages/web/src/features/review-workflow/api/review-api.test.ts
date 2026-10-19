import { afterEach, describe, expect, it, vi } from 'vitest'

import { fetchReviewEvents, setSceneStatus, type ReviewEvent } from './review-api'

const EVENT: ReviewEvent = {
  id: 10,
  fromStatus: 'draft',
  toStatus: 'in_review',
  actor: { id: 1, username: 'owner' },
  comment: null,
  auto: false,
  createdAt: '2026-10-19T12:00:00+00:00',
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('setSceneStatus', () => {
  it('отправляет POST /api/scenes/{id}/status с целевым статусом', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(201, { status: 'in_review', event: EVENT }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await setSceneStatus(7, 'in_review')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/scenes/7/status',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ to: 'in_review' }) })
    )
    expect(result.status).toBe('in_review')
    expect(result.event).toEqual(EVENT)
  })

  it('передаёт комментарий при отклонении', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(201, { status: 'draft', event: EVENT }))
    vi.stubGlobal('fetch', fetchMock)

    await setSceneStatus(7, 'draft', 'Нужно доразметить машины')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/scenes/7/status',
      expect.objectContaining({
        body: JSON.stringify({ to: 'draft', comment: 'Нужно доразметить машины' }),
      })
    )
  })

  it('пробрасывает RU-текст ошибки backend (422)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(422, { error: 'Недопустимый переход статуса сцены' }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(setSceneStatus(7, 'approved')).rejects.toThrow(
      'Недопустимый переход статуса сцены'
    )
  })

  it('fallback-текст, если тело ошибки не JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('oops', { status: 500 })))

    await expect(setSceneStatus(7, 'approved')).rejects.toThrow('Не удалось изменить статус сцены')
  })
})

describe('fetchReviewEvents', () => {
  it('запрашивает GET /api/scenes/{id}/review-events и возвращает события', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { events: [EVENT] }))
    vi.stubGlobal('fetch', fetchMock)

    const events = await fetchReviewEvents(7)

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/scenes/7/review-events',
      expect.objectContaining({})
    )
    expect(events).toEqual([EVENT])
  })

  it('бросает ошибку с текстом backend при сбое', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(404, { error: 'Сцена не найдена' }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchReviewEvents(7)).rejects.toThrow('Сцена не найдена')
  })
})
