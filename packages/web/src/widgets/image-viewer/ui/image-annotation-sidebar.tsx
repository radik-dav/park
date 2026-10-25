import { useState, type ReactElement } from 'react'

import { ClassesManagerDialog } from '@/features/annotation-classes'
import { Panel } from '@/shared/ui/panel'

export function ImageAnnotationSidebar(): ReactElement {
  const [isClassesManagerOpen, setIsClassesManagerOpen] = useState(false)

  return (
    <Panel aria-labelledby="image-annotation-heading" className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="image-annotation-heading" className="text-sm font-semibold">
          Объекты (0)
        </h2>
        <button
          type="button"
          onClick={() => {
            setIsClassesManagerOpen(true)
          }}
          className="shrink-0 rounded px-1.5 py-0.5 text-xs text-accent hover:bg-raised"
        >
          Классы…
        </button>
      </div>
      <ul aria-label="Объекты сцены" />
      {isClassesManagerOpen ? (
        <ClassesManagerDialog
          onClose={() => {
            setIsClassesManagerOpen(false)
          }}
        />
      ) : null}
    </Panel>
  )
}
