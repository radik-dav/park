import { strToU8, zipSync } from 'fflate'

/** Имя version-папки внутри zip — как ждёт nuscenes-devkit (dataroot/v1.0-pca/). */
export const NUSCENES_VERSION_DIR = 'v1.0-pca'

/** Таблицы nuScenes → zip-байты devkit-папки (issue #55). */
export function buildNuscenesZip(tables: Record<string, unknown[]>): Uint8Array {
  const files: Record<string, Uint8Array> = {}
  for (const [tableName, rows] of Object.entries(tables)) {
    files[`${NUSCENES_VERSION_DIR}/${tableName}`] = strToU8(JSON.stringify(rows, null, 2))
  }
  return zipSync(files)
}

export function buildNuscenesExportFileName(sceneFileName: string): string {
  const baseName = sceneFileName.replace(/^.*[/\\]/, '').replace(/\.(pcd|ply|las|laz)$/i, '')
  return `${baseName}_nuscenes.zip`
}
