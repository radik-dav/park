import { downloadJsonFile } from './download-json-file'

export function downloadAnnotationJson(data: unknown, fileName: string): void {
  downloadJsonFile(data, fileName)
}
