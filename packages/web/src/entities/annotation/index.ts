export { migrateAnnotationToV2 } from './lib/migrate-annotation-to-v2'
export {
  getRestoredAnnotationDocument,
  setRestoredAnnotationDocument,
} from './model/restored-annotation-document'
export type {
  ImageAnnotation,
  ImageAnnotationShape,
  ImageAnnotationSnapshot,
  ImageAnnotationTool,
} from './model/image-annotation'
export type {
  AnnotationAttributeValue,
  AnnotationClassDefinition,
  AnnotationClassRef,
  AnnotationCuboid,
  AnnotationDocument,
  AnnotationExportMetadata,
  AnnotationObject,
  AnnotationObjectV1,
  AnnotationPoint2D,
  AnnotationRotation,
  AnnotationSceneV1,
  AnnotationSceneV2,
  AnnotationShape,
  AnnotationV1Document,
  AnnotationV2Document,
  AnnotationVec3,
  CuboidAnnotationShape,
  ImageSourceReference,
  PointAnnotationShape,
  PointCloudSourceReference,
  PolygonAnnotationShape,
  PolylineAnnotationShape,
  RectAnnotationShape,
} from './model/types'
