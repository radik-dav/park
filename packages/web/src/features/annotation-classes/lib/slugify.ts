/**
 * label → slug (зеркало backend `slugify_label`, issue #53).
 * ascii lower, остальные символы → дефис, повторы схлопываются.
 * `null`, если после нормализации нет ни одной буквы/цифры (например, кириллица) —
 * тогда id генерирует backend (`class-{uuid8}`).
 */
export function slugifyLabel(label: string): string | null {
  let slug = ''
  let lastDash = true // не даём slug начаться с дефиса
  for (const char of label.trim()) {
    if (/[a-z0-9]/i.test(char)) {
      slug += char.toLowerCase()
      lastDash = false
    } else if (!lastDash) {
      slug += '-'
      lastDash = true
    }
  }
  slug = slug.replace(/-+$/, '')
  if (slug === '' || slug.length > 64) {
    return null
  }
  return slug
}
