import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAnnotationKeyboardShortcuts } from './use-annotation-keyboard-shortcuts'

function pressKey(key: string, target?: HTMLElement): void {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  })
  ;(target ?? window).dispatchEvent(event)
}

function setupHandlers(
  overrides: Partial<Parameters<typeof useAnnotationKeyboardShortcuts>[0]> = {}
) {
  return {
    isSceneLoaded: vi.fn(() => true),
    addCuboid: vi.fn(),
    removeSelectedCuboid: vi.fn(),
    setTransformMode: vi.fn(),
    clearSelection: vi.fn(),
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

  it('не реагирует на прочие клавиши', () => {
    act(() => {
      pressKey('q')
    })

    expect(handlers.addCuboid).not.toHaveBeenCalled()
    expect(handlers.setTransformMode).not.toHaveBeenCalled()
  })
})
