import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { useAnnotationSaveStatusStore } from '../model/use-annotation-save-status-store'
import { AnnotationSaveStatus } from './annotation-save-status'

describe('AnnotationSaveStatus', () => {
  beforeEach(() => {
    useAnnotationSaveStatusStore.getState().reset()
  })

  it('показывает «Сохранено» при статусе saved', () => {
    useAnnotationSaveStatusStore.getState().markSaved()
    render(<AnnotationSaveStatus />)
    expect(screen.getByText('Сохранено')).toBeInTheDocument()
  })

  it('показывает «Несохранённые изменения» при статусе unsaved', () => {
    useAnnotationSaveStatusStore.getState().markUnsaved()
    render(<AnnotationSaveStatus />)
    expect(screen.getByText('Несохранённые изменения')).toBeInTheDocument()
  })

  it('не отображает статус без загруженной сцены', () => {
    render(<AnnotationSaveStatus />)
    expect(screen.queryByRole('status')).toBeNull()
  })
})
