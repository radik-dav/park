import { History } from 'lucide-react'
import { useEffect, useState, type ReactElement } from 'react'

import { SCENE_STATUS_LABELS } from '@/entities/scene'
import { Button } from '@/shared/ui/button'
import { IconButton } from '@/shared/ui/icon-button'
import { useToastStore } from '@/shared/ui/toast'

import type { ReviewActionSpec, ReviewRole } from '../lib/transitions'
import { availableReviewActions } from '../lib/transitions'
import { useReviewStore } from '../model/use-review-store'
import { StatusBadge } from './status-badge'

function showError(error: unknown, fallback: string): void {
  useToastStore.getState().showToast('error', error instanceof Error ? error.message : fallback)
}

const ACTION_VARIANTS: Record<ReviewActionSpec['action'], 'primary' | 'secondary' | 'danger'> = {
  submit: 'primary',
  approve: 'primary',
  reject: 'danger',
  reopen: 'secondary',
}

export interface ReviewControlsProps {
  /** Роль текущего пользователя (передаёт виджет — FSD: feature не знает об auth). */
  readonly role: ReviewRole
}

/**
 * Бейдж статуса открытой сцены + действия review workflow (issue #59):
 * отправка на ревью, принятие, отклонение с комментарием, переоткрытие,
 * история статусов. Рендерится в шапке редактора.
 */
export function ReviewControls({ role }: ReviewControlsProps): ReactElement | null {
  const sceneKey = useReviewStore((state) => state.sceneKey)
  const sceneId = useReviewStore((state) => state.sceneId)
  const status = useReviewStore((state) => state.status)
  const isTransitioning = useReviewStore((state) => state.isTransitioning)
  const transition = useReviewStore((state) => state.transition)
  const [isRejectOpen, setIsRejectOpen] = useState(false)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)

  if (sceneKey === null) {
    return null
  }

  const actions = availableReviewActions(status, role)
  const isDisabled = isTransitioning || sceneId === null

  const runAction = (spec: ReviewActionSpec): void => {
    if (spec.requiresComment) {
      setIsRejectOpen(true)
      return
    }
    transition(spec.to).catch((error: unknown) => {
      showError(error, 'Не удалось изменить статус сцены')
    })
  }

  return (
    <div className="flex items-center gap-2" data-testid="review-controls">
      <StatusBadge status={status} />
      {actions.map((spec) => (
        <Button
          key={spec.action}
          variant={ACTION_VARIANTS[spec.action]}
          size="sm"
          disabled={isDisabled}
          title={sceneId === null ? 'Сцена ещё не сохранена' : undefined}
          onClick={() => {
            runAction(spec)
          }}
        >
          {spec.label}
        </Button>
      ))}
      <IconButton
        label="История статусов"
        onClick={() => {
          setIsHistoryOpen(true)
        }}
      >
        <History size={16} aria-hidden="true" />
      </IconButton>
      {isRejectOpen ? (
        <RejectDialog
          isPending={isTransitioning}
          onCancel={() => {
            setIsRejectOpen(false)
          }}
          onConfirm={(comment) => {
            transition('draft', comment)
              .then(() => {
                setIsRejectOpen(false)
              })
              .catch((error: unknown) => {
                showError(error, 'Не удалось отклонить сцену')
              })
          }}
        />
      ) : null}
      {isHistoryOpen ? (
        <HistoryDialog
          onClose={() => {
            setIsHistoryOpen(false)
          }}
        />
      ) : null}
    </div>
  )
}

interface RejectDialogProps {
  readonly isPending: boolean
  readonly onConfirm: (comment: string) => void
  readonly onCancel: () => void
}

/** Диалог отклонения: комментарий обязателен (правило backend — 400 без него). */
function RejectDialog({ isPending, onConfirm, onCancel }: RejectDialogProps): ReactElement {
  const [comment, setComment] = useState('')
  const trimmed = comment.trim()

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Отклонить сцену"
      className="fixed inset-0 z-40 flex items-center justify-center bg-base/70 p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm rounded-lg border border-edge bg-surface p-4 shadow-xl"
        onClick={(event) => {
          event.stopPropagation()
        }}
      >
        <h2 className="text-sm font-semibold text-fg">Отклонить сцену</h2>
        <p className="mt-2 text-xs text-muted">
          Сцена вернётся в черновик. Комментарий обязателен — он попадёт в историю статусов.
        </p>
        <textarea
          className="mt-3 h-24 w-full resize-none rounded-md border border-edge bg-base p-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
          placeholder="Что нужно исправить?"
          aria-label="Комментарий к отклонению"
          value={comment}
          onChange={(event) => {
            setComment(event.target.value)
          }}
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onCancel}>
            Отмена
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={trimmed.length === 0 || isPending}
            onClick={() => {
              onConfirm(trimmed)
            }}
          >
            Отклонить
          </Button>
        </div>
      </div>
    </div>
  )
}

interface HistoryDialogProps {
  readonly onClose: () => void
}

/** Диалог истории статусов: загружает события при открытии. */
function HistoryDialog({ onClose }: HistoryDialogProps): ReactElement {
  const events = useReviewStore((state) => state.events)
  const isHistoryLoading = useReviewStore((state) => state.isHistoryLoading)
  const loadHistory = useReviewStore((state) => state.loadHistory)

  useEffect(() => {
    loadHistory().catch((error: unknown) => {
      showError(error, 'Не удалось загрузить историю статусов')
    })
  }, [loadHistory])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="История статусов"
      className="fixed inset-0 z-40 flex items-center justify-center bg-base/70 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[70vh] w-full max-w-md flex-col rounded-lg border border-edge bg-surface p-4 shadow-xl"
        onClick={(event) => {
          event.stopPropagation()
        }}
      >
        <h2 className="text-sm font-semibold text-fg">История статусов</h2>
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {isHistoryLoading && events === null ? (
            <p className="text-xs text-muted">Загрузка…</p>
          ) : null}
          {events !== null && events.length === 0 ? (
            <p className="text-xs text-muted">Переходов статуса ещё не было.</p>
          ) : null}
          {events !== null && events.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {events.map((event) => (
                <li key={event.id} className="rounded-md border border-edge bg-base p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-fg">
                      {event.fromStatus === null
                        ? SCENE_STATUS_LABELS[event.toStatus]
                        : `${SCENE_STATUS_LABELS[event.fromStatus]} → ${SCENE_STATUS_LABELS[event.toStatus]}`}
                    </span>
                    {event.auto ? (
                      <span className="rounded-full border border-edge px-1.5 py-0.5 text-[10px] text-muted">
                        авто
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 text-[11px] text-muted">
                    {event.actor?.username ?? 'система'} ·{' '}
                    {new Date(event.createdAt).toLocaleString('ru-RU')}
                  </div>
                  {event.comment !== null ? (
                    <p className="mt-1 text-xs text-fg">{event.comment}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="mt-4 flex justify-end">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Закрыть
          </Button>
        </div>
      </div>
    </div>
  )
}
