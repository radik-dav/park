import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api/review-api', () => ({
  setSceneStatus: vi.fn(),
  fetchReviewEvents: vi.fn(),
}))

import { fetchReviewEvents, setSceneStatus, type ReviewEvent } from '../api/review-api'
import { useReviewStore } from '../model/use-review-store'
import { ReviewControls } from './review-controls'

const EVENT: ReviewEvent = {
  id: 1,
  fromStatus: 'draft',
  toStatus: 'in_review',
  actor: { id: 2, username: 'annotator' },
  comment: null,
  auto: false,
  createdAt: '2026-10-19T12:00:00+00:00',
}

describe('ReviewControls', () => {
  beforeEach(() => {
    vi.mocked(setSceneStatus).mockReset()
    vi.mocked(fetchReviewEvents).mockReset()
    useReviewStore.getState().reset()
  })

  it('ничего не рендерит, пока сцена не открыта', () => {
    const { container } = render(<ReviewControls role="owner" />)

    expect(container).toBeEmptyDOMElement()
  })

  it('annotator на черновике видит «Отправить на ревью»', () => {
    useReviewStore.getState().bindScene('demo.pcd', { id: 5, status: 'draft' })

    render(<ReviewControls role="annotator" />)

    expect(screen.getByTestId('scene-status-badge')).toHaveTextContent('Черновик')
    expect(screen.getByRole('button', { name: 'Отправить на ревью' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Принять' })).not.toBeInTheDocument()
  })

  it('owner на ревью видит «Принять» и «Отклонить»; отправка уходит в API', async () => {
    vi.mocked(setSceneStatus).mockResolvedValue({
      status: 'approved',
      event: { ...EVENT, toStatus: 'approved' },
    })
    useReviewStore.getState().bindScene('demo.pcd', { id: 5, status: 'in_review' })

    render(<ReviewControls role="owner" />)

    fireEvent.click(screen.getByRole('button', { name: 'Принять' }))

    await waitFor(() => {
      expect(setSceneStatus).toHaveBeenCalledWith(5, 'approved', undefined)
    })
    expect(screen.getByTestId('scene-status-badge')).toHaveTextContent('Принята')
  })

  it('annotator на ревью не имеет действий, но видит историю', () => {
    useReviewStore.getState().bindScene('demo.pcd', { id: 5, status: 'in_review' })

    render(<ReviewControls role="annotator" />)

    expect(screen.queryByRole('button', { name: 'Принять' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Отклонить' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'История статусов' })).toBeInTheDocument()
  })

  it('отклонение блокируется без комментария и уходит с ним', async () => {
    vi.mocked(setSceneStatus).mockResolvedValue({
      status: 'draft',
      event: { ...EVENT, toStatus: 'draft', comment: 'Пропущены пешеходы' },
    })
    useReviewStore.getState().bindScene('demo.pcd', { id: 5, status: 'in_review' })

    render(<ReviewControls role="owner" />)
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }))

    const dialog = screen.getByRole('dialog', { name: 'Отклонить сцену' })
    // Кнопка подтверждения внутри диалога — disabled, пока комментарий пуст.
    const dialogConfirm = within(dialog).getByRole('button', { name: 'Отклонить' })
    expect(dialogConfirm).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Комментарий к отклонению'), {
      target: { value: '  Пропущены пешеходы  ' },
    })

    expect(dialogConfirm).toBeEnabled()
    fireEvent.click(dialogConfirm)

    await waitFor(() => {
      expect(setSceneStatus).toHaveBeenCalledWith(5, 'draft', 'Пропущены пешеходы')
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Отклонить сцену' })).not.toBeInTheDocument()
    })
  })

  it('история: загружает события и показывает переход, актора и комментарий', async () => {
    vi.mocked(fetchReviewEvents).mockResolvedValue([
      {
        ...EVENT,
        id: 2,
        fromStatus: 'in_review',
        toStatus: 'draft',
        actor: { id: 1, username: 'owner' },
        comment: 'Пропущены пешеходы',
      },
      EVENT,
    ])
    useReviewStore.getState().bindScene('demo.pcd', { id: 5, status: 'draft' })

    render(<ReviewControls role="owner" />)
    fireEvent.click(screen.getByRole('button', { name: 'История статусов' }))

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'История статусов' })).toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.getByText('Пропущены пешеходы')).toBeInTheDocument()
    })
    expect(screen.getByText('На ревью → Черновик')).toBeInTheDocument()
    expect(screen.getByText('Черновик → На ревью')).toBeInTheDocument()
    expect(screen.getByText(/owner/)).toBeInTheDocument()
    expect(fetchReviewEvents).toHaveBeenCalledWith(5)
  })

  it('пустая история показывает заглушку', async () => {
    vi.mocked(fetchReviewEvents).mockResolvedValue([])
    useReviewStore.getState().bindScene('demo.pcd', { id: 5, status: 'draft' })

    render(<ReviewControls role="owner" />)
    fireEvent.click(screen.getByRole('button', { name: 'История статусов' }))

    await waitFor(() => {
      expect(screen.getByText('Переходов статуса ещё не было.')).toBeInTheDocument()
    })
  })

  it('действия недоступны, пока сцена не сохранена (нет id)', () => {
    useReviewStore.getState().bindScene('new.pcd', null)

    render(<ReviewControls role="owner" />)

    expect(screen.getByRole('button', { name: 'Отправить на ревью' })).toBeDisabled()
  })
})
