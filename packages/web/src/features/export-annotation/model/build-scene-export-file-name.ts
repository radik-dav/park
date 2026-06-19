export function buildSceneExportFileName(sceneFileName: string): string {
  const baseName = sceneFileName.replace(/^.*[/\\]/, '').replace(/\.(pcd|ply)$/i, '')
  return `${baseName}_annotations.json`
}
