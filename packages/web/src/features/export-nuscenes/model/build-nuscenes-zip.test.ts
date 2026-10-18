import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { mapCuboidsToNuscenesTables } from '../lib/map-to-nuscenes'
import {
  buildNuscenesExportFileName,
  buildNuscenesZip,
  NUSCENES_VERSION_DIR,
} from './build-nuscenes-zip'

const EXPECTED_TABLES = [
  'attribute.json',
  'calibrated_sensor.json',
  'category.json',
  'ego_pose.json',
  'instance.json',
  'log.json',
  'map.json',
  'sample.json',
  'sample_annotation.json',
  'sample_data.json',
  'scene.json',
  'sensor.json',
  'visibility.json',
]

describe('buildNuscenesZip', () => {
  it('упаковывает все 13 devkit-таблиц в папку v1.0-pca', () => {
    const tables = mapCuboidsToNuscenesTables({
      cuboids: [],
      classes: [],
      sceneKey: 'demo.pcd',
      fileName: 'demo.pcd',
      format: 'pcd',
    })

    const files = unzipSync(buildNuscenesZip(tables))
    const names = Object.keys(files).sort()

    expect(names).toHaveLength(13)
    expect(names).toEqual(EXPECTED_TABLES.map((name) => `${NUSCENES_VERSION_DIR}/${name}`).sort())
  })

  it('каждый файл — валидный JSON-массив', () => {
    const tables = mapCuboidsToNuscenesTables({
      cuboids: [],
      classes: [],
      sceneKey: 'demo.pcd',
      fileName: 'demo.pcd',
      format: 'pcd',
    })

    const files = unzipSync(buildNuscenesZip(tables))

    for (const [name, bytes] of Object.entries(files)) {
      const parsed: unknown = JSON.parse(strFromU8(bytes))
      expect(Array.isArray(parsed), name).toBe(true)
    }
  })
})

describe('buildNuscenesExportFileName', () => {
  it('заменяет расширение сцены на _nuscenes.zip', () => {
    expect(buildNuscenesExportFileName('demo.pcd')).toBe('demo_nuscenes.zip')
    expect(buildNuscenesExportFileName('scan.LAS')).toBe('scan_nuscenes.zip')
    expect(buildNuscenesExportFileName('folder/scan.ply')).toBe('scan_nuscenes.zip')
  })
})
