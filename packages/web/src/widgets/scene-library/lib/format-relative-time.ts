/** Относительное время на русском: «только что», «N мин назад», «N ч назад», «N дн назад» или дата. */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const timestamp = Date.parse(iso)
  if (Number.isNaN(timestamp)) {
    return iso
  }

  const diffSeconds = Math.max(0, Math.round((now.getTime() - timestamp) / 1000))
  if (diffSeconds < 60) {
    return 'только что'
  }
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) {
    return `${String(diffMinutes)} мин назад`
  }
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) {
    return `${String(diffHours)} ч назад`
  }
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 7) {
    return `${String(diffDays)} дн назад`
  }

  return new Date(timestamp).toLocaleDateString('ru-RU')
}
