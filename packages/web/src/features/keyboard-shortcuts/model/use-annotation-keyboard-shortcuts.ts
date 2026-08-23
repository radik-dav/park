import { useEffect, useRef } from 'react'

/** Совпадает с TransformControlMode из widgets/cuboid-annotation (features не импортируют widgets). */
export type ShortcutTransformMode = 'translate' | 'rotate' | 'scale'

export interface AnnotationShortcutHandlers {
  isSceneLoaded: () => boolean
  addCuboid: () => void
  removeSelectedCuboid: () => void
  setTransformMode: (mode: ShortcutTransformMode) => void
  clearSelection: () => void
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  return (
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  )
}

/**
 * Глобальные горячие клавиши разметки:
 * N — новый бокс, Delete/Backspace — удалить выбранный, G/R/S — режим манипулятора,
 * Escape — снять выделение. Игнорируются при вводе в полях и с модификаторами.
 */
export function useAnnotationKeyboardShortcuts(handlers: AnnotationShortcutHandlers): void {
  const handlersRef = useRef(handlers)

  useEffect(() => {
    handlersRef.current = handlers
  })

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }
      if (isTypingTarget(event.target)) {
        return
      }

      const current = handlersRef.current

      switch (event.key.toLowerCase()) {
        case 'n':
          if (current.isSceneLoaded()) {
            event.preventDefault()
            current.addCuboid()
          }
          break
        case 'delete':
        case 'backspace':
          event.preventDefault()
          current.removeSelectedCuboid()
          break
        case 'g':
          current.setTransformMode('translate')
          break
        case 'r':
          current.setTransformMode('rotate')
          break
        case 's':
          current.setTransformMode('scale')
          break
        case 'escape':
          current.clearSelection()
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])
}
