import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAnnotationKeyboardShortcuts } from './use-annotation-keyboard-shortcuts'

function pressKey(
  key: string,
  target?: HTMLElement,
  modifiers?: { ctrl?: boolean; meta?: boolean; shift?: boolean }
): void {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ctrlKey: modifiers?.ctrl === true,
    metaKey: modifiers?.meta === true,
    shiftKey: modifiers?.shift === true,
  })
  ;(target ?? window).dispatchEvent(event)
}

function setupHandlers(
  overrides: Partial<Parameters<typeof useAnnotationKeyboardShortcuts>[0]> = {}
) {
  return {
    isSceneLoaded: vi.fn(() => true),
    getSceneKind: vi.fn(() => 'point_cloud' as const),
    addCuboid: vi.fn(),
    removeSelectedCuboid: vi.fn(),
    duplicateSelectedCuboid: vi.fn(),
    setTransformMode: vi.fn(),
    applyCameraPreset: vi.fn(),
    toggleMeasureMode: vi.fn(),
    escapeMeasureMode: vi.fn(() => false),
    clearSelection: vi.fn(),
    setImageTool: vi.fn(),
    completeImageDraft: vi.fn(),
    removeLastImageDraftPoint: vi.fn(),
    cancelImageDraft: vi.fn(),
    removeSelectedImage: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    ...overrides,
  }
}

describe('useAnnotationKeyboardShortcuts', () => {
  let handlers: ReturnType<typeof setupHandlers>

  beforeEach(() => {
    handlers = setupHandlers()
    renderHook(() => {
      useAnnotationKeyboardShortcuts(handlers)
    })
  })

  it.each([
    ['n', 'addCuboid'],
    ['N', 'addCuboid'],
    ['Delete', 'removeSelectedCuboid'],
    ['Backspace', 'removeSelectedCuboid'],
    ['g', 'setTransformMode'],
    ['r', 'setTransformMode'],
    ['s', 'setTransformMode'],
    ['Escape', 'clearSelection'],
  ] as const)('%s вызывает обработчик', (key, handler) => {
    act(() => {
      pressKey(key)
    })

    expect(handlers[handler]).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['g', 'translate'],
    ['r', 'rotate'],
    ['s', 'scale'],
  ] as const)('%s переключает режим на %s', (key, mode) => {
    act(() => {
      pressKey(key)
    })

    expect(handlers.setTransformMode).toHaveBeenCalledWith(mode)
  })

  it('N не добавляет бокс без загруженной сцены', () => {
    handlers.isSceneLoaded = vi.fn(() => false)
    act(() => {
      pressKey('n')
    })

    expect(handlers.addCuboid).not.toHaveBeenCalled()
  })

  it('игнорирует нажатия в полях ввода', () => {
    const input = document.createElement('input')
    document.body.appendChild(input)

    act(() => {
      pressKey('n', input)
      pressKey('Delete', input)
    })

    expect(handlers.addCuboid).not.toHaveBeenCalled()
    expect(handlers.removeSelectedCuboid).not.toHaveBeenCalled()
    input.remove()
  })

  it('игнорирует сочетания с модификаторами', () => {
    const event = new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true })
    act(() => {
      window.dispatchEvent(event)
    })

    expect(handlers.setTransformMode).not.toHaveBeenCalled()
  })

  it('Ctrl+Z вызывает undo, Ctrl+Shift+Z и Ctrl+Y — redo', () => {
    act(() => {
      pressKey('z', undefined, { ctrl: true })
    })
    expect(handlers.undo).toHaveBeenCalledTimes(1)
    expect(handlers.redo).not.toHaveBeenCalled()

    act(() => {
      pressKey('z', undefined, { ctrl: true, shift: true })
    })
    act(() => {
      pressKey('y', undefined, { ctrl: true })
    })
    expect(handlers.redo).toHaveBeenCalledTimes(2)

    act(() => {
      pressKey('z', undefined, { meta: true })
    })
    expect(handlers.undo).toHaveBeenCalledTimes(2)
  })

  it('Ctrl+Z в поле ввода не перехватывается (нативный undo текста)', () => {
    const input = document.createElement('input')
    document.body.appendChild(input)

    act(() => {
      pressKey('z', input, { ctrl: true })
    })

    expect(handlers.undo).not.toHaveBeenCalled()
    input.remove()
  })

  it('Ctrl+D и Cmd+D вызывают дублирование выбранного', () => {
    act(() => {
      pressKey('d', undefined, { ctrl: true })
    })
    act(() => {
      pressKey('d', undefined, { meta: true })
    })

    expect(handlers.duplicateSelectedCuboid).toHaveBeenCalledTimes(2)
  })

  it('Ctrl+D в поле ввода не перехватывается', () => {
    const input = document.createElement('input')
    document.body.appendChild(input)

    act(() => {
      pressKey('d', input, { ctrl: true })
    })

    expect(handlers.duplicateSelectedCuboid).not.toHaveBeenCalled()
    input.remove()
  })

  it.each([
    ['1', 'front'],
    ['3', 'side'],
    ['7', 'top'],
  ] as const)('%s применяет пресет камеры %s', (key, preset) => {
    act(() => {
      pressKey(key)
    })

    expect(handlers.applyCameraPreset).toHaveBeenCalledWith(preset)
  })

  it('M переключает режим измерения', () => {
    act(() => {
      pressKey('m')
    })

    expect(handlers.toggleMeasureMode).toHaveBeenCalledTimes(1)
  })

  it('Escape сначала отдаётся измерению, потом снимает выделение', () => {
    handlers.escapeMeasureMode = vi.fn(() => true)
    act(() => {
      pressKey('Escape')
    })
    expect(handlers.escapeMeasureMode).toHaveBeenCalledTimes(1)
    expect(handlers.clearSelection).not.toHaveBeenCalled()

    handlers.escapeMeasureMode = vi.fn(() => false)
    act(() => {
      pressKey('Escape')
    })
    expect(handlers.clearSelection).toHaveBeenCalledTimes(1)
  })

  it('прочие сочетания с модификаторами по-прежнему игнорируются', () => {
    act(() => {
      pressKey('n', undefined, { ctrl: true })
      pressKey('delete', undefined, { ctrl: true })
    })

    expect(handlers.addCuboid).not.toHaveBeenCalled()
    expect(handlers.removeSelectedCuboid).not.toHaveBeenCalled()
  })

  it('не реагирует на прочие клавиши', () => {
    act(() => {
      pressKey('q')
    })

    expect(handlers.addCuboid).not.toHaveBeenCalled()
    expect(handlers.setTransformMode).not.toHaveBeenCalled()
  })

  it.each([
    ['v', 'select'],
    ['r', 'rect'],
    ['p', 'polygon'],
    ['l', 'polyline'],
    ['k', 'point'],
  ] as const)('image %s выбирает инструмент %s', (key, tool) => {
    handlers.getSceneKind = vi.fn(() => 'image' as const)
    act(() => {
      pressKey(key)
    })

    expect(handlers.setImageTool).toHaveBeenCalledWith(tool)
    expect(handlers.setTransformMode).not.toHaveBeenCalled()
  })

  it('image Enter и Backspace редактируют draft, Delete удаляет объект', () => {
    handlers.getSceneKind = vi.fn(() => 'image' as const)
    act(() => {
      pressKey('Enter')
      pressKey('Backspace')
      pressKey('Delete')
    })

    expect(handlers.completeImageDraft).toHaveBeenCalledTimes(1)
    expect(handlers.removeLastImageDraftPoint).toHaveBeenCalledTimes(1)
    expect(handlers.removeSelectedImage).toHaveBeenCalledTimes(1)
    expect(handlers.removeSelectedCuboid).not.toHaveBeenCalled()
  })

  it('image Escape отменяет draft, а Ctrl+D не дублирует cuboid', () => {
    handlers.getSceneKind = vi.fn(() => 'image' as const)
    act(() => {
      pressKey('Escape')
      pressKey('d', undefined, { ctrl: true })
    })

    expect(handlers.cancelImageDraft).toHaveBeenCalledTimes(1)
    expect(handlers.duplicateSelectedCuboid).not.toHaveBeenCalled()
  })
})
