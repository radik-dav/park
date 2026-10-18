import { useEffect, useRef, useState, type ReactElement } from 'react'

import type { ClassDefinition } from '@/entities/annotation-class'

import { useAnnotationClassesStore } from '../model/annotation-classes-store'
import { ClassColorDot } from './class-color-dot'
import { ClassCreateForm } from './class-create-form'

export interface ClassSelectProps {
  /** Текущий classId; неизвестный id показывается как сырой текст. */
  value: string
  onChange: (classId: string) => void
  ariaLabel?: string
}

/**
 * Выпадающий выбор класса с цветными маркерами и созданием «на лету»
 * («+ Новый класс» внизу списка).
 */
export function ClassSelect({ value, onChange, ariaLabel }: ClassSelectProps): ReactElement {
  const classes = useAnnotationClassesStore((state) => state.classes)
  const [isOpen, setIsOpen] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)

  const current = classes.find((item) => item.id === value)

  useEffect(() => {
    if (!isOpen) {
      return
    }
    const handlePointerDown = (event: PointerEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) {
        setIsOpen(false)
        setIsCreating(false)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [isOpen])

  const selectClass = (classId: string): void => {
    onChange(classId)
    setIsOpen(false)
    setIsCreating(false)
  }

  const handleButtonKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setActiveIndex(
        Math.max(
          0,
          classes.findIndex((item) => item.id === value)
        )
      )
      setIsOpen(true)
    }
  }

  const handleListKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      setIsOpen(false)
      setIsCreating(false)
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => Math.min(index + 1, classes.length - 1))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => Math.max(index - 1, 0))
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const active = classes[activeIndex]
      if (active !== undefined) {
        selectClass(active.id)
      }
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={ariaLabel ?? 'Класс аннотации'}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen((open) => !open)
          setIsCreating(false)
        }}
        onKeyDown={handleButtonKeyDown}
        className="flex w-full items-center gap-2 rounded border border-edge bg-base px-2 py-1 text-left text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent"
      >
        <ClassColorDot color={current?.color ?? null} />
        <span className="min-w-0 flex-1 truncate">
          {current?.label ?? (value === '' ? 'Выберите класс' : value)}
        </span>
        <span aria-hidden="true" className="text-muted">
          ▾
        </span>
      </button>

      {isOpen ? (
        <div
          role="listbox"
          aria-label="Список классов"
          tabIndex={-1}
          onKeyDown={handleListKeyDown}
          className="absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded border border-edge bg-raised p-1 shadow-lg"
        >
          {classes.map((item: ClassDefinition, index: number) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={item.id === value}
              onMouseEnter={() => {
                setActiveIndex(index)
              }}
              onClick={() => {
                selectClass(item.id)
              }}
              className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs text-fg ${
                index === activeIndex ? 'bg-surface' : ''
              } ${item.id === value ? 'font-medium' : ''}`}
            >
              <ClassColorDot color={item.color} />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
            </button>
          ))}

          {isCreating ? (
            <ClassCreateForm
              onCreated={(classId) => {
                selectClass(classId)
              }}
              onCancel={() => {
                setIsCreating(false)
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setIsCreating(true)
              }}
              className="mt-1 w-full rounded border-t border-edge px-2 py-1.5 text-left text-xs text-accent hover:bg-surface"
            >
              + Новый класс
            </button>
          )}
        </div>
      ) : null}
    </div>
  )
}
