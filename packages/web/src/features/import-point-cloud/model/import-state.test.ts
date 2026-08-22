import { describe, expect, it } from 'vitest'

import { validatePointCloudFile } from './import-state'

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
