import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ImportPointCloudOverlay } from './import-point-cloud-overlay'

describe('ImportPointCloudOverlay', () => {
  it('показывает dropzone и кнопку выбора файла', () => {
    const onPickFile = vi.fn()
    render(
      <ImportPointCloudOverlay
        status="idle"
        message={null}
        progress={null}
        onPickFile={onPickFile}
        onCancel={vi.fn()}
      />
    )

    expect(screen.getByText('Перетащите облако точек сюда')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать файл' }))
    expect(onPickFile).toHaveBeenCalledTimes(1)
  })

  it('показывает ошибку импорта', () => {
    render(
      <ImportPointCloudOverlay
        status="error"
        message="Поддерживаются только файлы .pcd, .ply, .las и .laz"
        progress={null}
        onPickFile={vi.fn()}
        onCancel={vi.fn()}
      />
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Поддерживаются только файлы .pcd, .ply, .las и .laz'
    )
  })

  it('показывает состояние загрузки', () => {
    render(
      <ImportPointCloudOverlay
        status="loading"
        message="Загрузка файла..."
        progress={null}
        onPickFile={vi.fn()}
        onCancel={vi.fn()}
      />
    )

    expect(screen.getByRole('status')).toHaveTextContent('Загрузка файла...')
  })

  it('на этапе чтения показывает детерминантный прогресс и кнопку «Отмена»', () => {
    const onCancel = vi.fn()
    render(
      <ImportPointCloudOverlay
        status="loading"
        message="Чтение файла… 42%"
        progress={{ stage: 'reading', fraction: 0.42 }}
        onPickFile={vi.fn()}
        onCancel={onCancel}
      />
    )

    const progressbar = screen.getByRole('progressbar')
    expect(progressbar).toHaveAttribute('aria-valuenow', '42')
    expect(screen.getByRole('status')).toHaveTextContent('Чтение файла… 42%')

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('на этапе обработки показывает спиннер без прогресс-бара', () => {
    render(
      <ImportPointCloudOverlay
        status="loading"
        message="Обработка облака точек…"
        progress={{ stage: 'parsing' }}
        onPickFile={vi.fn()}
        onCancel={vi.fn()}
      />
    )

    expect(screen.getByRole('status')).toHaveTextContent('Обработка облака точек…')
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Отмена' })).toBeInTheDocument()
  })

  it('рендерится модальным слоем с подложкой (читается поверх загруженной сцены)', () => {
    const { container } = render(
      <ImportPointCloudOverlay
        status="loading"
        message="Обработка облака точек…"
        progress={{ stage: 'parsing' }}
        onPickFile={vi.fn()}
        onCancel={vi.fn()}
      />
    )

    expect(container.firstChild).toHaveClass('bg-base/80')
  })
})
