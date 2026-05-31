import type { AnnotationV1 } from './map-to-annotation-v1'

export function downloadAnnotationJson(annotation: AnnotationV1, fileName: string): void {
  const json = JSON.stringify(annotation, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()

  URL.revokeObjectURL(url)
}
