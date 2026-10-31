import type { ClassDefinition } from '@/entities/annotation-class'
import type {
  ImageAnnotation,
  ImageAnnotationShape,
} from '@/entities/annotation/model/image-annotation'

export interface CocoAnnotation {
  readonly id: number
  readonly image_id: number
  readonly category_id: number
  readonly bbox: readonly [number, number, number, number]
  readonly area: number
  readonly iscrowd: 0
  readonly segmentation?: readonly (readonly number[])[]
}

export interface CocoDocument {
  readonly info: { readonly description: string }
  readonly licenses: readonly []
  readonly images: readonly [
    { readonly id: 1; readonly file_name: string; readonly width: number; readonly height: number },
  ]
  readonly categories: readonly { readonly id: number; readonly name: string }[]
  readonly annotations: readonly CocoAnnotation[]
}

export interface MapImageToCocoInput {
  readonly fileName: string
  readonly width: number
  readonly height: number
  readonly classes: readonly ClassDefinition[]
  readonly objects: readonly ImageAnnotation[]
}

type ExportableImageShape = Extract<ImageAnnotationShape, { readonly type: 'rect' | 'polygon' }>

function polygonArea(points: ImageAnnotationShape & { readonly type: 'polygon' }): number {
  const vertices = points.polygon.points
  const doubledArea = vertices.reduce((sum, point, index) => {
    const next = vertices[(index + 1) % vertices.length]
    return next === undefined ? sum : sum + point.x * next.y - next.x * point.y
  }, 0)
  return Math.abs(doubledArea) / 2
}

function mapShapeToCoco(
  shape: ExportableImageShape,
  categoryId: number,
  annotationId: number
): CocoAnnotation {
  const base = { id: annotationId, image_id: 1, category_id: categoryId, iscrowd: 0 } as const
  if (shape.type === 'rect') {
    const { x, y, width, height } = shape.rect
    return { ...base, bbox: [x, y, width, height], area: width * height }
  }

  const points = shape.polygon.points
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const maxX = Math.max(...xs)
  const maxY = Math.max(...ys)
  return {
    ...base,
    segmentation: [points.flatMap((point) => [point.x, point.y])],
    bbox: [minX, minY, maxX - minX, maxY - minY],
    area: polygonArea(shape),
  }
}

export function mapImageToCoco(input: MapImageToCocoInput): CocoDocument {
  const annotations: CocoAnnotation[] = []
  for (const object of input.objects) {
    if (object.shape.type !== 'rect' && object.shape.type !== 'polygon') {
      continue
    }
    const categoryIndex = input.classes.findIndex((definition) => definition.id === object.classId)
    if (categoryIndex < 0) {
      throw new Error(`Не найден класс ${object.classId} для экспорта COCO`)
    }
    annotations.push(mapShapeToCoco(object.shape, categoryIndex + 1, annotations.length + 1))
  }

  return {
    info: { description: 'ПАРК COCO export' },
    licenses: [],
    images: [{ id: 1, file_name: input.fileName, width: input.width, height: input.height }],
    categories: input.classes.map((definition, index) => ({
      id: index + 1,
      name: definition.label,
    })),
    annotations,
  }
}
