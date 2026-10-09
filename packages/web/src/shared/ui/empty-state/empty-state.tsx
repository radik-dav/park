import type { ReactElement, ReactNode } from 'react'

export interface EmptyStateProps {
  icon: ReactNode
  title: string
  description?: string
  children?: ReactNode
}

export function EmptyState({ icon, title, description, children }: EmptyStateProps): ReactElement {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="text-muted">{icon}</div>
      <h2 className="text-sm font-medium text-fg">{title}</h2>
      {description !== undefined ? (
        <p className="max-w-md text-xs text-muted">{description}</p>
      ) : null}
      {children}
    </div>
  )
}
