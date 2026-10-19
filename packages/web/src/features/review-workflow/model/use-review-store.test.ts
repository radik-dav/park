import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api/review-api', () => ({
  setSceneStatus: vi.fn(),
  fetchReviewEvents: vi.fn(),
}))

import { fetchReviewEvents, setSceneStatus, type ReviewEvent } from '../api/review-api'
import { useReviewStore } from './use-review-store'

const EVENT: ReviewEvent = {
  id: 1,
  fromStatus: 'draft',
  toStatus: 'in_review',
  actor: { id: 1, username: 'owner' },
  comment: null,
  auto: false,
  createdAt: '2026-10-19T12:00:00+00:00',
}

describe('useReviewStore', () => {
  beforeEach(() => {
    vi.mocked(setSceneStatus).mockReset()
    vi.mocked(fetchReviewEvents).mockReset()
    useReviewStore.getState().reset()
  })

  it('bindScene с summary берёт id и статус из реестра', () => {
    useReviewStore.getState().bindScene('demo.pcd', { id: 5, status: 'in_review' })

    const state = useReviewStore.getState()
    expect(state.sceneKey).toBe('demo.pcd')
    expect(state.sceneId).toBe(5)
    expect(state.status).toBe('in_review')
  })

  it('bindScene без summary — новая сцена: draft без id', () => {
    useReviewStore.getState().bindScene('new.pcd', null)

    const state = useReviewStore.getState()
    expect(state.sceneId).toBeNull()
    expect(state.status).toBe('draft')
  })

  it('applySavedStatus обновляет статус из ответа автосохранения', () => {
    useReviewStore.getState().bindScene('demo.pcd', { id: 5, status: 'approved' })

    useReviewStore.getState().applySavedStatus('draft')

    expect(useReviewStore.getState().status).toBe('draft')
  })

  it('transition вызывает API и обновляет статус, история сбрасывается', async () => {
    vi.mocked(setSceneStatus).mockResolvedValue({ status: 'in_review', event: EVENT })
    useReviewStore.getState().bindScene('demo.pcd', { id: 5, status: 'draft' })
    useReviewStore.setState({ events: [EVENT] })

    await useReviewStore.getState().transition('in_review')

    expect(setSceneStatus).toHaveBeenCalledWith(5, 'in_review', undefined)
    expect(useReviewStore.getState().status).toBe('in_review')
    expect(useReviewStore.getState().events).toBeNull()
    expect(useReviewStore.getState().isTransitioning).toBe(false)
  })

  it('transition без sceneId бросает понятную ошибку и не зовёт API', async () => {
    useReviewStore.getState().bindScene('new.pcd', null)

    await expect(useReviewStore.getState().transition('in_review')).rejects.toThrow(
      'Сцена ещё не сохранена'
    )
    expect(setSceneStatus).not.toHaveBeenCalled()
  })

  it('transition передаёт комментарий и пробрасывает ошибку API', async () => {
    vi.mocked(setSceneStatus).mockRejectedValue(new Error('При отклонении комментарий обязателен'))
    useReviewStore.getState().bindScene('demo.pcd', { id: 5, status: 'in_review' })

    await expect(useReviewStore.getState().transition('draft', 'пусто')).rejects.toThrow(
      'При отклонении комментарий обязателен'
    )
    expect(setSceneStatus).toHaveBeenCalledWith(5, 'draft', 'пусто')
    expect(useReviewStore.getState().status).toBe('in_review')
    expect(useReviewStore.getState().isTransitioning).toBe(false)
  })

  it('loadHistory загружает события', async () => {
    vi.mocked(fetchReviewEvents).mockResolvedValue([EVENT])
    useReviewStore.getState().bindScene('demo.pcd', { id: 5, status: 'in_review' })

    await useReviewStore.getState().loadHistory()

    expect(fetchReviewEvents).toHaveBeenCalledWith(5)
    expect(useReviewStore.getState().events).toEqual([EVENT])
    expect(useReviewStore.getState().isHistoryLoading).toBe(false)
  })

  it('loadHistory без sceneId — no-op', async () => {
    await useReviewStore.getState().loadHistory()

    expect(fetchReviewEvents).not.toHaveBeenCalled()
  })
})
