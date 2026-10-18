export function downloadNuscenesZip(content: Uint8Array, fileName: string): void {
  const blob = new Blob([content as unknown as BlobPart], { type: 'application/zip' })
  const url = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()

  URL.revokeObjectURL(url)
}
