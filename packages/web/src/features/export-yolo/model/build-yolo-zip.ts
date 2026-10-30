import { strToU8, zipSync } from 'fflate'

export interface BuildYoloZipInput {
  readonly sceneFileName: string
  readonly labels: string
  readonly classesText: string
}

function sceneBaseName(sceneFileName: string): string {
  return sceneFileName.replace(/^.*[/\\]/, '').replace(/\.(jpe?g|png|webp)$/i, '')
}

export function buildYoloZip(input: BuildYoloZipInput): Uint8Array {
  return zipSync({
    [`labels/${sceneBaseName(input.sceneFileName)}.txt`]: strToU8(input.labels),
    'classes.txt': strToU8(input.classesText),
  })
}

export function buildYoloExportFileName(sceneFileName: string): string {
  return `${sceneBaseName(sceneFileName)}_yolo.zip`
}
