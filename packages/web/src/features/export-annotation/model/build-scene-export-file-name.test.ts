import { describe, expect, it } from 'vitest'

import { buildSceneExportFileName } from './build-scene-export-file-name'

describe('buildSceneExportFileName', () => {
  it('формирует имя {scene_name}_annotations.json без расширения point cloud', () => {
    expect(buildSceneExportFileName('demo.ply')).toBe('demo_annotations.json')
    expect(buildSceneExportFileName('scan.pcd')).toBe('scan_annotations.json')
  })

  it('использует базовое имя при вложенном пути', () => {
    expect(buildSceneExportFileName('datasets/demo-001/scan.ply')).toBe('scan_annotations.json')
  })
})
