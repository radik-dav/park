import { Trash2 } from 'lucide-react'
import type { MouseEvent as ReactMouseEvent, ReactElement } from 'react'

import { ClassColorDot, useAnnotationClassesStore } from '@/features/annotation-classes'
import { IconButton } from '@/shared/ui/icon-button'

import { useCuboidAnnotationStore } from '../model/use-cuboid-annotation-store'

function formatCuboidAnnotationId(annotationId: string): string {
  if (annotationId.length <= 12) {
    return annotationId
  }
  return `${annotationId.slice(0, 8)}…${annotationId.slice(-4)}`
}

export function CuboidAnnotationListPanel(): ReactElement {
  const cuboids = useCuboidAnnotationStore((state) => state.cuboids)
  const selectedId = useCuboidAnnotationStore((state) => state.selectedId)
  const selectCuboid = useCuboidAnnotationStore((state) => state.selectCuboid)
  const removeCuboid = useCuboidAnnotationStore((state) => state.removeCuboid)
  const classes = useAnnotationClassesStore((state) => state.classes)

  const count = cuboids.length

  function handleRemove(annotationId: string, event: ReactMouseEvent<HTMLButtonElement>): void {
    event.stopPropagation()
    event.preventDefault()
    removeCuboid(annotationId)
  }

  return (
    <section
      className="space-y-2"
      aria-labelledby="cuboid-annotation-list-heading"
      data-testid="cuboid-annotation-list-panel"
    >
      <h3
        id="cuboid-annotation-list-heading"
        className="text-xs font-medium uppercase tracking-wide text-muted"
      >
        Список аннотаций ({count})
      </h3>
      <ul className="max-h-52 space-y-1 overflow-y-auto text-sm">
        {count === 0 ? (
          <li className="text-xs text-muted">Пока нет аннотаций</li>
        ) : (
          cuboids.map((item) => (
            <li key={item.id}>
              <div className="flex w-full gap-1 rounded">
                <button
                  type="button"
                  onClick={() => {
                    selectCuboid(item.id)
                  }}
                  aria-pressed={item.id === selectedId}
                  className={`min-w-0 flex-1 rounded px-2 py-1.5 text-left outline-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent ${
                    item.id === selectedId
                      ? 'border border-accent bg-raised'
                      : 'border border-transparent'
                  }`}
                >
                  <div className="truncate font-mono text-xs text-fg" title={item.id}>
                    {formatCuboidAnnotationId(item.id)}
                  </div>
                  <div
                    className="flex items-center gap-1.5 truncate text-muted"
                    title={item.classId}
                  >
                    <ClassColorDot
                      color={
                        classes.find((classItem) => classItem.id === item.classId)?.color ?? null
                      }
                    />
                    <span className="truncate">
                      {classes.find((classItem) => classItem.id === item.classId)?.label ??
                        item.classId}
                    </span>
                  </div>
                </button>
                <IconButton
                  label={`Удалить аннотацию ${item.id}`}
                  className="self-center hover:text-danger"
                  onClick={(evt) => {
                    handleRemove(item.id, evt)
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </IconButton>
              </div>
            </li>
          ))
        )}
      </ul>
    </section>
  )
}
