import type { ReactElement } from 'react'

/** Цветной маркер класса; null — нейтральный (класс неизвестен справочнику). */
export function ClassColorDot({ color }: { color: string | null }): ReactElement {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-edge"
      style={{ backgroundColor: color ?? 'transparent' }}
    />
  )
}
