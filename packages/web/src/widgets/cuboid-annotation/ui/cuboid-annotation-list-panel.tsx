import type { MouseEvent as ReactMouseEvent, ReactElement } from 'react'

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
        className="text-sm font-medium text-slate-700 dark:text-slate-300"
      >
        Список аннотаций ({count})
      </h3>
      <ul className="max-h-52 space-y-1 overflow-y-auto text-sm">
        {count === 0 ? (
          <li className="text-slate-500 dark:text-slate-400">Пока нет аннотаций</li>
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
                  className={`min-w-0 flex-1 rounded px-2 py-1.5 text-left outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:bg-slate-800 ${
                    item.id === selectedId
                      ? 'border border-emerald-500 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-950'
                      : 'border border-transparent'
                  }`}
                >
                  <div
                    className="truncate font-mono text-xs text-slate-700 dark:text-slate-300"
                    title={item.id}
                  >
                    {formatCuboidAnnotationId(item.id)}
                  </div>
                  <div
                    className="truncate text-slate-600 dark:text-slate-300"
                    title={item.className}
                  >
                    Класс: {item.className}
                  </div>
                </button>
                <button
                  type="button"
                  className="shrink-0 self-center rounded border border-red-300 px-2 py-1 text-xs text-red-800 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                  aria-label={`Удалить аннотацию ${item.id}`}
                  onClick={(evt) => {
                    handleRemove(item.id, evt)
                  }}
                >
                  Удалить
                </button>
              </div>
            </li>
          ))
        )}
      </ul>
    </section>
  )
}
