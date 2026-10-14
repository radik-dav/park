import { describe, expect, it } from 'vitest'

import { useAppViewStore } from './app-view-store'

describe('useAppViewStore', () => {
  it('переключает экраны library/editor', () => {
    useAppViewStore.setState({ view: 'editor' })

    useAppViewStore.getState().openLibrary()
    expect(useAppViewStore.getState().view).toBe('library')

    useAppViewStore.getState().openEditor()
    expect(useAppViewStore.getState().view).toBe('editor')
  })
})
