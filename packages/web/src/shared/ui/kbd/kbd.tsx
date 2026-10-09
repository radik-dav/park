import type { ReactElement, ReactNode } from 'react'

export function Kbd({ children }: { children: ReactNode }): ReactElement {
  return (
    <kbd className="rounded border border-edge bg-raised px-1.5 py-0.5 font-mono text-[11px] leading-none text-fg">
      {children}
    </kbd>
  )
}
