import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { buildYoloExportFileName, buildYoloZip } from './build-yolo-zip'

describe('buildYoloZip', () => {
  it('создаёт labels/<scene>.txt и classes.txt', () => {
    const files = unzipSync(
      buildYoloZip({
        sceneFileName: 'folder/scene.png',
        labels: '0 0.3 0.45 0.5 0.5\n',
        classesText: 'Машина\n',
      })
    )

    expect(Object.keys(files).sort()).toEqual(['classes.txt', 'labels/scene.txt'])
    expect(strFromU8(files['labels/scene.txt'] ?? new Uint8Array())).toBe('0 0.3 0.45 0.5 0.5\n')
    expect(strFromU8(files['classes.txt'] ?? new Uint8Array())).toBe('Машина\n')
  })

  it('строит имя zip на основе image-файла', () => {
    expect(buildYoloExportFileName('scene.png')).toBe('scene_yolo.zip')
    expect(buildYoloExportFileName('folder/photo.JPEG')).toBe('photo_yolo.zip')
  })
})
