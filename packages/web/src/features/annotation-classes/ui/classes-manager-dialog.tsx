import { useState, type ReactElement } from 'react'

import type { ClassDefinition } from '@/entities/annotation-class'
import { Button } from '@/shared/ui/button'
import { ConfirmDialog } from '@/shared/ui/confirm-dialog'

import { useAnnotationClassesStore } from '../model/annotation-classes-store'
import { ClassColorDot } from './class-color-dot'
import { ClassCreateForm } from './class-create-form'

export interface ClassesManagerDialogProps {
  onClose: () => void
}

/**
 * Редактор справочника классов: правка label/цвета, удаление, добавление.
 * id (slug) неизменяем — на него ссылаются документы аннотаций.
 */
export function ClassesManagerDialog({ onClose }: ClassesManagerDialogProps): ReactElement {
  const classes = useAnnotationClassesStore((state) => state.classes)
  const [isCreating, setIsCreating] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<ClassDefinition | null>(null)

  const deleteClass = useAnnotationClassesStore((state) => state.deleteClass)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Классы аннотаций"
      className="fixed inset-0 z-40 flex items-center justify-center bg-base/70 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-lg border border-edge bg-surface p-4 shadow-xl"
        onClick={(event) => {
          event.stopPropagation()
        }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-fg">Классы аннотаций</h2>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Закрыть
          </Button>
        </div>

        <ul className="mt-3 max-h-72 space-y-1 overflow-auto">
          {classes.map((item) => (
            <ClassRow
              key={item.id}
              item={item}
              onDelete={() => {
                setPendingDelete(item)
              }}
            />
          ))}
          {classes.length === 0 ? (
            <li className="px-1 py-2 text-xs text-muted">Справочник пуст</li>
          ) : null}
        </ul>

        {isCreating ? (
          <div className="mt-2">
            <ClassCreateForm
              onCreated={() => {
                setIsCreating(false)
              }}
              onCancel={() => {
                setIsCreating(false)
              }}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setIsCreating(true)
            }}
            className="mt-3 w-full rounded border border-dashed border-edge px-2 py-1.5 text-xs text-accent hover:bg-raised"
          >
            + Добавить класс
          </button>
        )}

        {pendingDelete !== null ? (
          <ConfirmDialog
            title={`Удалить класс «${pendingDelete.label}»?`}
            description="Аннотации с этим классом не удаляются: в сохранённых документах останется снимок класса. Существующие боксы покажут класс как неизвестный."
            confirmLabel="Удалить"
            onCancel={() => {
              setPendingDelete(null)
            }}
            onConfirm={() => {
              void deleteClass(pendingDelete.id)
              setPendingDelete(null)
            }}
          />
        ) : null}
      </div>
    </div>
  )
}

function ClassRow({
  item,
  onDelete,
}: {
  item: ClassDefinition
  onDelete: () => void
}): ReactElement {
  const updateClass = useAnnotationClassesStore((state) => state.updateClass)
  const [labelDraft, setLabelDraft] = useState(item.label)

  const commitLabel = (): void => {
    const trimmed = labelDraft.trim()
    if (trimmed === '' || trimmed === item.label) {
      setLabelDraft(item.label)
      return
    }
    void updateClass(item.id, { label: trimmed, color: item.color })
  }

  return (
    <li className="flex items-center gap-2 rounded px-1 py-1 hover:bg-raised">
      <input
        type="color"
        value={item.color}
        aria-label={`Цвет класса ${item.label}`}
        onChange={(event) => {
          void updateClass(item.id, { label: item.label, color: event.target.value })
        }}
        className="h-6 w-8 shrink-0 cursor-pointer rounded border border-edge bg-base"
      />
      <input
        type="text"
        value={labelDraft}
        aria-label={`Название класса ${item.id}`}
        onChange={(event) => {
          setLabelDraft(event.target.value)
        }}
        onBlur={commitLabel}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commitLabel()
          }
        }}
        className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-xs text-fg hover:border-edge focus:border-edge focus-visible:outline-2 focus-visible:outline-accent"
      />
      <span className="shrink-0 font-mono text-[10px] text-muted">{item.id}</span>
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Удалить класс ${item.label}`}
        className="shrink-0 rounded px-1.5 py-0.5 text-xs text-muted hover:text-danger"
      >
        ✕
      </button>
      <ClassColorDot color={item.color} />
    </li>
  )
}
