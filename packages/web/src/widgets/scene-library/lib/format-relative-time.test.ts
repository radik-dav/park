import { describe, expect, it } from 'vitest'

import { formatRelativeTime } from './format-relative-time'

const NOW = new Date('2026-10-13T12:00:00Z')

function isoSecondsAgo(seconds: number): string {
  return new Date(NOW.getTime() - seconds * 1000).toISOString()
}

describe('formatRelativeTime', () => {
  it('возвращает «только что» для разницы меньше минуты', () => {
    expect(formatRelativeTime(isoSecondsAgo(30), NOW)).toBe('только что')
  })

  it('возвращает минуты для разницы меньше часа', () => {
    expect(formatRelativeTime(isoSecondsAgo(5 * 60), NOW)).toBe('5 мин назад')
  })

  it('возвращает часы для разницы меньше суток', () => {
    expect(formatRelativeTime(isoSecondsAgo(3 * 3600), NOW)).toBe('3 ч назад')
  })

  it('возвращает дни для разницы меньше недели', () => {
    expect(formatRelativeTime(isoSecondsAgo(2 * 86400), NOW)).toBe('2 дн назад')
  })

  it('возвращает дату для разницы больше недели', () => {
    const oldIso = isoSecondsAgo(30 * 86400)
    expect(formatRelativeTime(oldIso, NOW)).toBe(new Date(oldIso).toLocaleDateString('ru-RU'))
  })

  it('возвращает исходную строку для невалидной даты', () => {
    expect(formatRelativeTime('не дата', NOW)).toBe('не дата')
  })
})
