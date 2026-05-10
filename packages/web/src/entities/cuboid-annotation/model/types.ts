/** Тройка XYZ в мировых координатах */
export type Vec3Tuple = readonly [number, number, number]

/** Углы Эйлера в радианах (order XYZ), как у THREE.Object3D.rotation */
export type EulerRadiansTuple = readonly [number, number, number]

export interface CuboidAnnotation {
  readonly id: string
  /** Класс / метка экземпляра */
  className: string
  position: Vec3Tuple
  rotation: EulerRadiansTuple
  scale: Vec3Tuple
}
