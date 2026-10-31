import { useEffect, useRef } from 'react'

/** Совпадает с TransformControlMode из widgets/cuboid-annotation (features не импортируют widgets). */
export type ShortcutTransformMode = 'translate' | 'rotate' | 'scale'

/** Совпадает с CameraPreset из features/camera-presets (без кросс-импорта features). */
export type ShortcutCameraPreset = 'top' | 'front' | 'side'
export type ShortcutSceneKind = 'point_cloud' | 'image' | null
export type ShortcutImageTool = 'select' | 'rect' | 'polygon' | 'polyline' | 'point'

export interface AnnotationShortcutHandlers {
  isSceneLoaded: () => boolean
  getSceneKind: () => ShortcutSceneKind
  addCuboid: () => void
  removeSelectedCuboid: () => void
  duplicateSelectedCuboid: () => void
  setTransformMode: (mode: ShortcutTransformMode) => void
  applyCameraPreset: (preset: ShortcutCameraPreset) => void
  toggleMeasureMode: () => void
  /** Escape в режиме измерения; true — событие поглощено, clearSelection не нужен. */
  escapeMeasureMode: () => boolean
  clearSelection: () => void
  setImageTool: (tool: ShortcutImageTool) => void
  completeImageDraft: () => void
  removeLastImageDraftPoint: () => void
  cancelImageDraft: () => void
  removeSelectedImage: () => void
  undo: () => void
  redo: () => void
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
 * N — новый бокс, Delete/Backspace — удалить выбранный, Ctrl/Cmd+D — дублировать,
 * G/R/S — режим манипулятора, 1/3/7 — вид спереди/сбоку/сверху (Blender-конвенция),
 * M — режим измерения; Escape — сброс измерения / выход из него, затем снятие выделения;
 * Ctrl/Cmd+Z — отменить, Ctrl/Cmd+Shift+Z и Ctrl/Cmd+Y — повторить.
 * Игнорируются при вводе в полях (чтобы работать с текстом, как ожидает ОС/браузер);
 * одиночные клавиши дополнительно игнорируются с любыми модификаторами.
 */
export function useAnnotationKeyboardShortcuts(handlers: AnnotationShortcutHandlers): void {
  const handlersRef = useRef(handlers)

  useEffect(() => {
    handlersRef.current = handlers
  })

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || isTypingTarget(event.target)) {
        return
      }

      const current = handlersRef.current
      const key = event.key.toLowerCase()

      // Сочетания с модификаторами: undo/redo и дублирование, остальное не наше.
      if (event.metaKey || event.ctrlKey) {
        if (key === 'z') {
          event.preventDefault()
          if (event.shiftKey) {
            current.redo()
          } else {
            current.undo()
          }
        } else if (key === 'y') {
          event.preventDefault()
          current.redo()
        } else if (key === 'd' && current.getSceneKind() === 'point_cloud') {
          event.preventDefault()
          current.duplicateSelectedCuboid()
        }
        return
      }
      if (event.altKey) {
        return
      }

      if (current.getSceneKind() === 'image') {
        switch (key) {
          case 'v':
            current.setImageTool('select')
            break
          case 'r':
            current.setImageTool('rect')
            break
          case 'p':
            current.setImageTool('polygon')
            break
          case 'l':
            current.setImageTool('polyline')
            break
          case 'k':
            current.setImageTool('point')
            break
          case 'enter':
            event.preventDefault()
            current.completeImageDraft()
            break
          case 'backspace':
            event.preventDefault()
            current.removeLastImageDraftPoint()
            break
          case 'delete':
            event.preventDefault()
            current.removeSelectedImage()
            break
          case 'escape':
            event.preventDefault()
            current.cancelImageDraft()
            current.clearSelection()
            break
          default:
            break
        }
        return
      }

      switch (key) {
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
        case '1':
          current.applyCameraPreset('front')
          break
        case '3':
          current.applyCameraPreset('side')
          break
        case '7':
          current.applyCameraPreset('top')
          break
        case 'm':
          current.toggleMeasureMode()
          break
        case 'escape':
          if (current.escapeMeasureMode()) {
            break
          }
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
