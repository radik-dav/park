/** Тройка XYZ в мировых координатах */
export type Vec3Tuple = readonly [number, number, number]

/** Углы Эйлера в радианах (order XYZ), как у THREE.Object3D.rotation */
export type EulerRadiansTuple = readonly [number, number, number]

export interface CuboidAnnotation {
  readonly id: string
  /** Ссылка на класс из справочника (slug, issue #53) */
  classId: string
  position: Vec3Tuple
  rotation: EulerRadiansTuple
  scale: Vec3Tuple
}
