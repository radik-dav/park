import { Trash2 } from 'lucide-react'
import { useState, type ReactElement } from 'react'

import type { ImageAnnotationShape } from '@/entities/annotation/model/image-annotation'
import {
  ClassColorDot,
  ClassesManagerDialog,
  ClassSelect,
  useAnnotationClassesStore,
} from '@/features/annotation-classes'
import { IconButton } from '@/shared/ui/icon-button'
import { Panel } from '@/shared/ui/panel'

import { useImageAnnotationStore } from '../model/use-image-annotation-store'

const SHAPE_LABELS: Readonly<Record<ImageAnnotationShape['type'], string>> = {
  rect: 'Прямоугольник',
  polygon: 'Полигон',
  polyline: 'Ломаная',
  point: 'Точка',
}

export function ImageAnnotationSidebar(): ReactElement {
  const [isClassesManagerOpen, setIsClassesManagerOpen] = useState(false)
  const classes = useAnnotationClassesStore((state) => state.classes)
  const objects = useImageAnnotationStore((state) => state.objects)
  const tags = useImageAnnotationStore((state) => state.tags)
  const selectedId = useImageAnnotationStore((state) => state.selectedId)
  const activeClassId = useImageAnnotationStore((state) => state.activeClassId)
  const setActiveClassId = useImageAnnotationStore((state) => state.setActiveClassId)
  const selectObject = useImageAnnotationStore((state) => state.selectObject)
  const removeObject = useImageAnnotationStore((state) => state.removeObject)
  const updateObjectClass = useImageAnnotationStore((state) => state.updateObjectClass)
  const toggleTag = useImageAnnotationStore((state) => state.toggleTag)

  return (
    <Panel aria-labelledby="image-annotation-heading" className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="image-annotation-heading" className="text-sm font-semibold">
          Объекты ({objects.length})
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

      <div className="space-y-2">
        <ClassSelect
          value={activeClassId ?? ''}
          ariaLabel="Класс новых объектов"
          onChange={setActiveClassId}
        />
        {classes.length === 0 && <p className="text-xs text-muted">Сначала создайте класс</p>}
      </div>

      <ul aria-label="Объекты сцены" className="space-y-2">
        {objects.length === 0 ? (
          <li className="text-xs text-muted">Пока нет аннотаций</li>
        ) : (
          objects.map((object) => {
            const definition = classes.find((item) => item.id === object.classId)
            return (
              <li key={object.id} className="space-y-1 rounded border border-edge p-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Выбрать объект ${object.id}`}
                    aria-pressed={selectedId === object.id}
                    onClick={() => {
                      selectObject(object.id)
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-raised ${
                      selectedId === object.id ? 'bg-raised text-fg' : 'text-muted'
                    }`}
                  >
                    <ClassColorDot color={definition?.color ?? null} />
                    <span>{SHAPE_LABELS[object.shape.type]}</span>
                  </button>
                  <IconButton
                    label={`Удалить аннотацию ${object.id}`}
                    className="hover:text-danger"
                    onClick={() => {
                      removeObject(object.id)
                    }}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </IconButton>
                </div>
                <ClassSelect
                  value={object.classId}
                  ariaLabel={`Класс объекта ${object.id}`}
                  onChange={(classId) => {
                    updateObjectClass(object.id, classId)
                  }}
                />
              </li>
            )
          })
        )}
      </ul>

      {classes.length > 0 && (
        <fieldset className="space-y-2 border-t border-edge pt-3">
          <legend className="px-1 text-xs font-medium uppercase tracking-wide text-muted">
            Теги сцены
          </legend>
          {classes.map((definition) => (
            <label key={definition.id} className="flex items-center gap-2 text-xs text-fg">
              <input
                type="checkbox"
                aria-label={`Тег ${definition.label}`}
                checked={tags.includes(definition.id)}
                onChange={() => {
                  toggleTag(definition.id)
                }}
                className="accent-accent"
              />
              <ClassColorDot color={definition.color} />
              <span>{definition.label}</span>
            </label>
          ))}
        </fieldset>
      )}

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
