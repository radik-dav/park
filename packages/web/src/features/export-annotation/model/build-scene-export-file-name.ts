export function buildSceneExportFileName(sceneFileName: string): string {
  const baseName = sceneFileName.replace(/^.*[/\\]/, '').replace(/\.(pcd|ply|las|laz)$/i, '')
  return `${baseName}_annotations.json`
}
