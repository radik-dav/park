import type { HTMLAttributes, ReactElement, ReactNode } from 'react'

export function StatusBar({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLElement>): ReactElement {
  return (
    <footer
      className={`flex h-7 shrink-0 items-center gap-4 border-t border-edge bg-surface px-3 text-xs text-muted ${className ?? ''}`}
      {...rest}
    >
      {children}
    </footer>
  )
}

export function StatusBarItem({ children }: { children: ReactNode }): ReactElement {
  return <span className="flex items-center gap-1 whitespace-nowrap">{children}</span>
}
