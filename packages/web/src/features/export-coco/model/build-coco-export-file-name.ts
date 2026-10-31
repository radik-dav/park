export function buildCocoExportFileName(sceneFileName: string): string {
  const baseName = sceneFileName.replace(/^.*[/\\]/, '').replace(/\.(jpe?g|png|webp)$/i, '')
  return `${baseName}_coco.json`
}
