import { fireEvent, render, screen } from '@testing-library/react'
import { unzipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useToastStore } from '@/shared/ui/toast'

import { ExportYoloButton } from './export-yolo-button'

const downloadYoloZipMock = vi.fn<(content: Uint8Array, fileName: string) => void>()

vi.mock('../model/download-yolo-zip', () => ({
  downloadYoloZip: (content: Uint8Array, fileName: string) => {
    downloadYoloZipMock(content, fileName)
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
        id: 'polygon',
        classId: 'car',
        shape: {
          type: 'polygon' as const,
          polygon: {
            points: [
              { x: 0, y: 0 },
              { x: 10, y: 0 },
              { x: 0, y: 10 },
            ],
          },
        },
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

describe('ExportYoloButton', () => {
  beforeEach(() => {
    downloadYoloZipMock.mockReset()
    useToastStore.setState({ toasts: [] })
  })

  it('скачивает YOLO zip и предупреждает о не-bbox данных', () => {
    render(<ExportYoloButton {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт YOLO' }))

    expect(downloadYoloZipMock).toHaveBeenCalledTimes(1)
    const [content, fileName] = downloadYoloZipMock.mock.calls[0] ?? []
    expect(fileName).toBe('scene_yolo.zip')
    expect(content).toBeInstanceOf(Uint8Array)
    expect(Object.keys(unzipSync(content ?? new Uint8Array())).sort()).toEqual([
      'classes.txt',
      'labels/scene.txt',
    ])
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toContain(
      'YOLO: полигоны, ломаные, точки и теги сцены не включены в экспорт.'
    )
  })

  it('при неизвестном классе показывает ошибку и не скачивает архив', () => {
    render(
      <ExportYoloButton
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
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт YOLO' }))

    expect(downloadYoloZipMock).not.toHaveBeenCalled()
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toContain(
      'Не найден класс unknown-class для экспорта YOLO'
    )
  })

  it('при экспорте только не-bbox объектов скачивает zip с пустым labels и показывает info', () => {
    render(
      <ExportYoloButton
        {...props}
        snapshot={{
          objects: [
            {
              id: 'polygon',
              classId: 'car',
              shape: {
                type: 'polygon' as const,
                polygon: {
                  points: [
                    { x: 0, y: 0 },
                    { x: 10, y: 0 },
                    { x: 0, y: 10 },
                  ],
                },
              },
            },
          ],
          tags: [],
        }}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Экспорт YOLO' }))

    expect(downloadYoloZipMock).toHaveBeenCalledTimes(1)
    const [content] = downloadYoloZipMock.mock.calls[0] ?? []
    const files = unzipSync(content ?? new Uint8Array())
    expect(new TextDecoder().decode(files['labels/scene.txt'] ?? new Uint8Array())).toBe('')
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toContain(
      'YOLO: полигоны, ломаные, точки и теги сцены не включены в экспорт.'
    )
  })
})
