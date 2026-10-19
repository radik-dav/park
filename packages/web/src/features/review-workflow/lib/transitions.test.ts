import { describe, expect, it } from 'vitest'

import type { SceneStatus } from '@/entities/scene'

import { availableReviewActions, type ReviewRole } from './transitions'

const STATUSES: SceneStatus[] = ['draft', 'in_review', 'approved']
const ROLES: ReviewRole[] = ['owner', 'annotator']

describe('availableReviewActions', () => {
  it('матрица роль × статус → действия (спека #59 §3)', () => {
    const matrix: Record<ReviewRole, Record<SceneStatus, string[]>> = {
      owner: {
        draft: ['submit'],
        in_review: ['approve', 'reject'],
        approved: ['reopen'],
      },
      annotator: {
        draft: ['submit'],
        in_review: [],
        approved: [],
      },
    }

    for (const role of ROLES) {
      for (const status of STATUSES) {
        const actions = availableReviewActions(status, role).map((spec) => spec.action)
        expect(actions, `${role} / ${status}`).toEqual(matrix[role][status])
      }
    }
  })

  it('отправка на ревью доступна обеим ролям и ведёт в in_review', () => {
    for (const role of ROLES) {
      const [submit] = availableReviewActions('draft', role)
      expect(submit?.to).toBe('in_review')
      expect(submit?.label).toBe('Отправить на ревью')
      expect(submit?.requiresComment).toBe(false)
    }
  })

  it('отклонение требует комментария и ведёт в draft', () => {
    const reject = availableReviewActions('in_review', 'owner').find(
      (spec) => spec.action === 'reject'
    )
    expect(reject?.to).toBe('draft')
    expect(reject?.requiresComment).toBe(true)
  })

  it('переоткрытие ведёт в draft', () => {
    const [reopen] = availableReviewActions('approved', 'owner')
    expect(reopen?.to).toBe('draft')
    expect(reopen?.label).toBe('Переоткрыть')
  })
})
