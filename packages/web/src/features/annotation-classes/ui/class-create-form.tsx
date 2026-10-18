import { useState, type ReactElement } from 'react'

import { pickFreeColor } from '../lib/palette'
import { useAnnotationClassesStore } from '../model/annotation-classes-store'

export interface ClassCreateFormProps {
  onCreated: (classId: string) => void
  onCancel: () => void
}

/** Inline-форма создания класса «на лету» (внутри ClassSelect и менеджера). */
export function ClassCreateForm({ onCreated, onCancel }: ClassCreateFormProps): ReactElement {
  const classes = useAnnotationClassesStore((state) => state.classes)
  const createClass = useAnnotationClassesStore((state) => state.createClass)
  const [label, setLabel] = useState('')
  const [color, setColor] = useState(() =>
    pickFreeColor(
      classes.map((item) => item.color),
      'new-class'
    )
  )
  const [isSaving, setIsSaving] = useState(false)

  const handleCreate = async (): Promise<void> => {
    const trimmed = label.trim()
    if (trimmed === '' || isSaving) {
      return
    }
    setIsSaving(true)
    const created = await createClass({ label: trimmed, color })
    setIsSaving(false)
    if (created !== null) {
      onCreated(created.id)
    }
  }

  return (
    <div className="mt-1 space-y-2 rounded border-t border-edge px-2 py-2">
      <label className="flex flex-col gap-1 text-xs text-muted">
        Название
        <input
          type="text"
          value={label}
          autoFocus
          onChange={(event) => {
            setLabel(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void handleCreate()
            }
          }}
          className="rounded border border-edge bg-base px-2 py-1 text-fg focus-visible:outline-2 focus-visible:outline-accent"
          aria-label="Название нового класса"
        />
      </label>
      <label className="flex items-center gap-2 text-xs text-muted">
        Цвет
        <input
          type="color"
          value={color}
          onChange={(event) => {
            setColor(event.target.value)
          }}
          className="h-6 w-10 cursor-pointer rounded border border-edge bg-base"
          aria-label="Цвет нового класса"
        />
      </label>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded px-2 py-1 text-xs text-muted hover:text-fg"
        >
          Отмена
        </button>
        <button
          type="button"
          disabled={label.trim() === '' || isSaving}
          onClick={() => {
            void handleCreate()
          }}
          className="rounded bg-accent px-2 py-1 text-xs text-accent-fg disabled:cursor-not-allowed disabled:opacity-50"
        >
          Создать
        </button>
      </div>
    </div>
  )
}
