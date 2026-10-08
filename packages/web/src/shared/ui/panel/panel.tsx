import type { HTMLAttributes, ReactElement } from 'react'

export function Panel({ children, className, ...rest }: HTMLAttributes<HTMLElement>): ReactElement {
  return (
    <aside
      className={`w-full shrink-0 overflow-y-auto border-t border-edge bg-surface p-4 lg:w-90 lg:border-l lg:border-t-0 ${className ?? ''}`}
      {...rest}
    >
      {children}
    </aside>
  )
}
