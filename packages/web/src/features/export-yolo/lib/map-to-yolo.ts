import type { ClassDefinition } from '@/entities/annotation-class'
import type { ImageAnnotation } from '@/entities/annotation/model/image-annotation'

export interface MapImageToYoloInput {
  readonly width: number
  readonly height: number
  readonly classes: readonly ClassDefinition[]
  readonly objects: readonly ImageAnnotation[]
}

export interface YoloMapping {
  readonly labels: string
  readonly classesText: string
}

function formatNumber(value: number): string {
  return String(Number(value.toFixed(6)))
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

export function mapImageToYolo(input: MapImageToYoloInput): YoloMapping {
  if (input.width <= 0 || input.height <= 0) {
    throw new Error(
      `Некорректные размеры изображения (${String(input.width)}×${String(input.height)}): ` +
        'ширина и высота должны быть больше нуля для экспорта YOLO'
    )
  }
  const rows: string[] = []
  for (const object of input.objects) {
    if (object.shape.type !== 'rect') {
      continue
    }
    const classIndex = input.classes.findIndex((definition) => definition.id === object.classId)
    if (classIndex < 0) {
      throw new Error(`Не найден класс ${object.classId} для экспорта YOLO`)
    }
    const { x, y, width, height } = object.shape.rect
    // YOLO требует нормализованные координаты в [0, 1]: rect за пределами холста клампится.
    const values = [
      clamp01((x + width / 2) / input.width),
      clamp01((y + height / 2) / input.height),
      clamp01(width / input.width),
      clamp01(height / input.height),
    ]
    rows.push(`${String(classIndex)} ${values.map(formatNumber).join(' ')}`)
  }

  return {
    labels: rows.length === 0 ? '' : `${rows.join('\n')}\n`,
    classesText:
      input.classes.length === 0 ? '' : `${input.classes.map((item) => item.label).join('\n')}\n`,
  }
}
