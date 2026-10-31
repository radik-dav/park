import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useToastStore } from '@/shared/ui/toast'

import { ExportCocoButton } from './export-coco-button'

const downloadCocoFileMock = vi.fn<(data: unknown, fileName: string) => void>()

vi.mock('../model/download-coco-file', () => ({
  downloadCocoFile: (data: unknown, fileName: string) => {
    downloadCocoFileMock(data, fileName)
  },
}))

const props = {
  fileName: 'scene.png',
  width: 200,
  height: 100,
  classes: [{ id: 'car', label: 'Машина', color: '#ff0000' }],
  snapshot: {
    objects: [
      {
        id: 'rect',
        classId: 'car',
        shape: { type: 'rect' as const, rect: { x: 10, y: 20, width: 100, height: 50 } },
      },
      {
        id: 'line',
        classId: 'car',
        shape: {
          type: 'polyline' as const,
          polyline: {
            points: [
              { x: 0, y: 0 },
              { x: 1, y: 1 },
            ],
          },
        },
      },
      {
        id: 'point',
        classId: 'car',
        shape: { type: 'point' as const, point: { x: 1, y: 1 } },
      },
    ],
    tags: ['car'],
  },
}

describe('ExportCocoButton', () => {
  beforeEach(() => {
    downloadCocoFileMock.mockReset()
    useToastStore.setState({ toasts: [] })
  })

  it('скачивает COCO JSON и предупреждает о пропущенных данных', () => {
    render(<ExportCocoButton {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт COCO' }))

    expect(downloadCocoFileMock).toHaveBeenCalledTimes(1)
    const [payload, fileName] = downloadCocoFileMock.mock.calls[0] ?? []
    expect(fileName).toBe('scene_coco.json')
    expect(payload).toMatchObject({
      images: [{ file_name: 'scene.png', width: 200, height: 100 }],
      annotations: [{ bbox: [10, 20, 100, 50] }],
    })
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toContain(
      'COCO: ломаные, точки и теги сцены не включены в экспорт.'
    )
  })

  it('не показывает предупреждение для полностью поддерживаемой сцены', () => {
    render(
      <ExportCocoButton
        {...props}
        snapshot={{ objects: props.snapshot.objects.slice(0, 1), tags: [] }}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт COCO' }))

    expect(useToastStore.getState().toasts).toEqual([])
  })

  it('при неизвестном классе показывает ошибку и не скачивает файл', () => {
    render(
      <ExportCocoButton
        {...props}
        snapshot={{
          objects: [
            {
              id: 'rect',
              classId: 'unknown-class',
              shape: { type: 'rect' as const, rect: { x: 10, y: 20, width: 100, height: 50 } },
            },
          ],
          tags: [],
        }}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт COCO' }))

    expect(downloadCocoFileMock).not.toHaveBeenCalled()
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toContain(
      'Не найден класс unknown-class для экспорта COCO'
    )
  })
})
