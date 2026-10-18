/**
 * Детерминированная палитра авто-цветов классов (issue #53).
 * Один и тот же id получает один цвет в любой сессии: hash(id) → индекс.
 */

/** Различимые цвета (тёмная тема сцены), порядок — от наиболее контрастных. */
export const CLASS_PALETTE: readonly string[] = [
  '#3b82f6', // blue
  '#ef4444', // red
  '#f59e0b', // amber
  '#10b981', // emerald
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#14b8a6', // teal
  '#f97316', // orange
  '#84cc16', // lime
  '#6366f1', // indigo
  '#06b6d4', // cyan
  '#a855f7', // purple
]

/** Цвет, не совпадающий с уже занятыми (первый свободный; иначе — по hash id). */
export function pickFreeColor(usedColors: readonly string[], seed: string): string {
  const used = new Set(usedColors.map((color) => color.toLowerCase()))
  const free = CLASS_PALETTE.find((color) => !used.has(color.toLowerCase()))
  return free ?? colorForClassId(seed)
}

const FALLBACK_COLOR = '#3b82f6'

export function colorForClassId(id: string): string {
  return CLASS_PALETTE[hashString(id) % CLASS_PALETTE.length] ?? FALLBACK_COLOR
}

function hashString(value: string): number {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0
  }
  return hash
}
