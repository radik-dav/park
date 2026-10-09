import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ImportPointCloudOverlay } from './import-point-cloud-overlay'

describe('ImportPointCloudOverlay', () => {
  it('показывает dropzone и кнопку выбора файла', () => {
    const onPickFile = vi.fn()
    render(<ImportPointCloudOverlay status="idle" message={null} onPickFile={onPickFile} />)

    expect(screen.getByText('Перетащите облако точек сюда')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать файл' }))
    expect(onPickFile).toHaveBeenCalledTimes(1)
  })

  it('показывает ошибку импорта', () => {
    render(
      <ImportPointCloudOverlay
        status="error"
        message="Поддерживаются только файлы .pcd, .ply, .las и .laz"
        onPickFile={vi.fn()}
      />
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Поддерживаются только файлы .pcd, .ply, .las и .laz'
    )
  })

  it('показывает состояние загрузки', () => {
    render(
      <ImportPointCloudOverlay status="loading" message="Загрузка файла..." onPickFile={vi.fn()} />
    )

    expect(screen.getByRole('status')).toHaveTextContent('Загрузка файла...')
  })
})
