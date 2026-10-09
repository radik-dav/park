import type { HTMLAttributes, ReactElement } from 'react'

export function Toolbar({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement>): ReactElement {
  return (
    <div
      className={`flex items-center gap-1 rounded-lg border border-edge bg-surface/90 p-1 shadow-lg backdrop-blur ${className ?? ''}`}
      {...rest}
    >
      {children}
    </div>
  )
}

export function ToolbarDivider(): ReactElement {
  return <div aria-hidden="true" className="mx-1 h-5 w-px bg-edge" />
}
