import type { ReactElement, ReactNode } from 'react'

export interface SegmentedControlOption<T extends string> {
  value: T
  /** aria-label и title опции (текст + хоткей, например «Перемещение (G)»). */
  label: string
  icon?: ReactNode
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedControlOption<T>[]
  value: T
  onChange: (value: T) => void
  ariaLabel: string
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: SegmentedControlProps<T>): ReactElement {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="flex items-center gap-0.5">
      {options.map((option) => {
        const isActive = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            aria-label={option.label}
            title={option.label}
            onClick={() => {
              onChange(option.value)
            }}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
              isActive ? 'bg-base text-fg shadow-sm' : 'text-muted hover:bg-base hover:text-fg'
            }`}
          >
            {option.icon}
          </button>
        )
      })}
    </div>
  )
}
