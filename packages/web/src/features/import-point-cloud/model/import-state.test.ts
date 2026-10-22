import { describe, expect, it } from 'vitest'

import { formatImportProgressMessage, validatePointCloudFile } from './import-state'

function fileWithName(name: string): File {
  return new File(['x'], name)
}

describe('validatePointCloudFile', () => {
  it.each(['scene.pcd', 'scene.ply', 'scene.las', 'scene.laz', 'SCENE.LAZ'])(
    'принимает поддерживаемое расширение (%s)',
    (name) => {
      expect(validatePointCloudFile(fileWithName(name))).toBeNull()
    }
  )

  it('отклоняет неподдерживаемое расширение', () => {
    expect(validatePointCloudFile(fileWithName('scene.txt'))).toBe(
      'Поддерживаются только файлы .pcd, .ply, .las и .laz'
    )
  })
})

describe('formatImportProgressMessage', () => {
  it('форматирует этап чтения с процентами', () => {
    expect(formatImportProgressMessage({ stage: 'reading', fraction: 0 })).toBe('Чтение файла… 0%')
    expect(formatImportProgressMessage({ stage: 'reading', fraction: 0.425 })).toBe(
      'Чтение файла… 43%'
    )
    expect(formatImportProgressMessage({ stage: 'reading', fraction: 1 })).toBe(
      'Чтение файла… 100%'
    )
  })

  it('форматирует этап обработки без процентов', () => {
    expect(formatImportProgressMessage({ stage: 'parsing' })).toBe('Обработка облака точек…')
  })
})
